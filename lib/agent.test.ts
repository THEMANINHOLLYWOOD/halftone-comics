import { describe, expect, it } from "vitest";
import { agentPrompt, agentSystem, defaultSuggestions, emptyPromise, fallbackPlan, MAX_MAKES, needsGo, pickStyle, readPlan, type AgentContext } from "./agent";
import { cleanStyle, isUserStyleId, styleIdFor, styleOf } from "./style-shape";

const styles = [
  { id: "prestige", name: "Prestige" },
  { id: "golden", name: "Golden Age" },
  { id: "u:sunset-noir-ab12c", name: "Sunset Noir" },
];
const shelf: AgentContext = { where: "shelf", circles: 0, files: [], styles, comics: [{ id: "last-light", title: "Last Light" }], people: [] };
const editing: AgentContext = {
  ...shelf,
  where: "editing",
  comic: { id: "last-light", title: "Last Light", style: "prestige", page: "Page 2 of 4", pageKind: "page", pages: 4, busy: false, editable: true },
  circles: 1,
};

describe("the studio chat", () => {
  it("makes several comics in different styles from one ask", () => {
    const plan = readPlan(
      {
        reply: "Three comics, coming up.",
        actions: [
          { type: "make", idea: "A lighthouse keeper's last night", style: "prestige", pages: 4 },
          { type: "make", idea: "A rocket mechanic saves the city", style: "Golden Age" },
          { type: "make", idea: "A detective in a city of rain", style: "sunset noir", pages: 40 },
        ],
        suggestions: ["Make them longer"],
      },
      shelf,
    );
    expect(plan.actions.map((a) => (a.type === "make" ? [a.style, a.pages] : null))).toEqual([
      ["prestige", 4],
      ["golden", 4],
      ["u:sunset-noir-ab12c", 12],
    ]);
    expect(plan.suggestions).toHaveLength(3);
    expect(plan.actions.every(needsGo)).toBe(true);
  });

  it("caps how many comics one answer can start", () => {
    const actions = Array.from({ length: 9 }, (_, i) => ({ type: "make", idea: `story ${i}`, style: "prestige" }));
    expect(readPlan({ reply: "ok", actions, suggestions: [] }, shelf).actions).toHaveLength(MAX_MAKES);
  });

  it("only changes a page that can be changed", () => {
    const ask = { reply: "ok", actions: [{ type: "edit", note: "Make the circled sky stormy" }, { type: "retake" }], suggestions: [] };
    expect(readPlan(ask, editing).actions.map((a) => a.type)).toEqual(["edit", "retake"]);
    expect(readPlan(ask, shelf).actions).toEqual([]);
    expect(readPlan(ask, { ...editing, comic: { ...editing.comic!, busy: true } }).actions).toEqual([]);
    expect(readPlan(ask, { ...editing, comic: { ...editing.comic!, editable: false } }).actions).toEqual([]);
  });

  it("never opens a comic it was not told about", () => {
    const plan = readPlan({ reply: "ok", actions: [{ type: "go", to: "comic", comic: "made-up" }, { type: "go", to: "comic", comic: "last-light" }, { type: "go", to: "nowhere" }] }, shelf);
    expect(plan.actions).toEqual([{ type: "go", to: "comic", comic: "last-light" }]);
  });

  it("pairs a comic in a new style with the style made in the same answer", () => {
    const withStyle = readPlan({ reply: "ok", actions: [{ type: "style", name: "Crayon", look: "wax crayon on brown paper" }, { type: "make", idea: "a dog's day", style: "new" }] }, shelf);
    expect(withStyle.actions[1]).toMatchObject({ type: "make", style: "new" });
    const alone = readPlan({ reply: "ok", actions: [{ type: "make", idea: "a dog's day", style: "new" }] }, shelf);
    expect(alone.actions[0]).toMatchObject({ style: "prestige" });
  });

  it("reads style names loosely and falls back", () => {
    expect(pickStyle("GOLDEN", styles, "prestige")).toBe("golden");
    expect(pickStyle("golden age style", styles, "prestige")).toBe("golden");
    expect(pickStyle("vaporwave", styles, "prestige")).toBe("prestige");
    expect(pickStyle("", styles, "prestige")).toBe("prestige");
  });

  it("always offers three next steps that fit where they are", () => {
    expect(readPlan({}, shelf).suggestions).toEqual(defaultSuggestions(shelf));
    expect(defaultSuggestions(editing)[0]).toBe("Change what I circled");
  });

  it("still works when the model cannot be reached", () => {
    expect(fallbackPlan("make the hat red", editing).actions).toEqual([{ type: "edit", note: "make the hat red" }]);
    expect(fallbackPlan("a cat who runs a bakery", shelf).actions[0]).toMatchObject({ type: "make", style: "prestige", pages: 4 });
    expect(fallbackPlan("  ", shelf).actions).toEqual([]);
    const several = fallbackPlan("make 3 comics, one Prestige and one Golden Age", shelf).actions;
    expect(several.map((a) => a.type === "make" && a.style)).toEqual(["prestige", "golden"]);
  });

  it("asks again when the answer promises comics but lists none", () => {
    const ask = "make 3 different comics, one in Prestige, one in Golden Age";
    expect(emptyPromise({ reply: "I set up three new comics for you.", actions: [], suggestions: [] }, ask)).toBe(true);
    expect(emptyPromise({ reply: "Three comics are ready below.", actions: [{ type: "make", idea: "x", style: "prestige", pages: 4 }], suggestions: [] }, ask)).toBe(false);
    expect(emptyPromise({ reply: "Prestige is a painted, moody look.", actions: [], suggestions: [] }, "what is prestige?")).toBe(false);
  });

  it("tells the model where they are and keeps the talk short", () => {
    expect(agentSystem(editing)).toContain('changing "Last Light", looking at Page 2 of 4');
    expect(agentSystem(editing)).toContain("circled 1 spot");
    const turns = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? ("assistant" as const) : ("user" as const), text: `line ${i}` }));
    const prompt = agentPrompt(turns);
    expect(prompt).not.toContain("line 7\n");
    expect(prompt.endsWith("You:")).toBe(true);
  });
});

describe("styles people make", () => {
  it("keeps what drawing needs and fills the rest", () => {
    const style = cleanStyle({ name: "  Crayon  Days ", art: "Wax crayon on brown kraft paper.", swatch: ["#123456", "red", "#abcdef"] }, "u:crayon-days-ab12c", "Maya");
    expect(style).toMatchObject({ id: "u:crayon-days-ab12c", name: "Crayon Days", by: "Maya", uses: 0 });
    expect(style!.swatch).toEqual(["#123456", "#abcdef", "#f2e3b3"]);
    expect(style!.print.length).toBeGreaterThan(10);
    expect(cleanStyle({ name: "No art" }, "u:no-art-ab12c")).toBeNull();
    expect(cleanStyle({ name: "x", art: "y" }, "prestige")).toBeNull();
  });

  it("names ids safely", () => {
    const id = styleIdFor("Crème Brûlée Noir!!", () => 0.123456);
    expect(isUserStyleId(id)).toBe(true);
    expect(id.startsWith("u:creme-brulee-noir-")).toBe(true);
    expect(isUserStyleId("u:../../x")).toBe(false);
  });

  it("draws a comic in its own style when it has one", () => {
    const own = cleanStyle({ name: "Crayon", art: "wax crayon" }, "u:crayon-ab12c")!;
    expect(styleOf({ era: "u:crayon-ab12c", style: own }).name).toBe("Crayon");
    expect(styleOf({ era: "golden" }).id).toBe("golden");
  });
});

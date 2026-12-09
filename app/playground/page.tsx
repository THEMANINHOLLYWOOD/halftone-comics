import type { Metadata } from "next";
import { Playground } from "@/components/lab/Playground";

export const metadata: Metadata = {
  title: "Playground",
  description: "Nano Banana 3 and GPT Image 2.6 side by side: create, edit with a brush, change the weather, cut out, split into layers, vectors, 4K, and bring pictures to life.",
};

export default function PlaygroundPage() {
  return <Playground />;
}

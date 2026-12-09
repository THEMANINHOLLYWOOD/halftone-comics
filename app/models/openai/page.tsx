import type { Metadata } from "next";
import { Breakdown } from "@/components/lab/Breakdown";

export const metadata: Metadata = {
  title: "GPT Image 2.6",
  description: "OpenAI's GPT Image 2.6 Sunburst and Flare, feature by feature, with a live example of each.",
};

export default function OpenAIPage() {
  return <Breakdown page="openai" />;
}

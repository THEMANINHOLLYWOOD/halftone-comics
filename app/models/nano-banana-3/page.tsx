import type { Metadata } from "next";
import { Breakdown } from "@/components/lab/Breakdown";

export const metadata: Metadata = {
  title: "Nano Banana 3",
  description: "Every new feature of Google's Nano Banana 3, with a live example of each.",
};

export default function NanoPage() {
  return <Breakdown page="nano" />;
}

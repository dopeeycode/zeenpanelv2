import type { Metadata } from "next";
import { RideDesk } from "@/components/rides/ride-desk";

export const metadata: Metadata = { title: "Uber" };

export default function UberPage() {
  return <RideDesk />;
}

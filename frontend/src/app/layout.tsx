import { WorkspaceShell } from "@/components/workspace";
import type { Metadata } from "next";
import "./globals.css";
import "./graphite.css";
import "./calendar.css";
import "./motion.css";
export const metadata: Metadata = { title: "Momentum — Your personal workspace", description: "Plan your day, focus on your work, and make meaningful progress." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" data-theme="dark"><body><WorkspaceShell>{children}</WorkspaceShell></body></html>;
}

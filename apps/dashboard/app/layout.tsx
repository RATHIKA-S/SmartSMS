import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/dm-sans/index.css";
import "./styles.css";
import { Shell } from "../components/shell";
export const metadata: Metadata = {
  title: "SmartSMS · Gateway console",
  description: "Private SMS gateway operations",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}

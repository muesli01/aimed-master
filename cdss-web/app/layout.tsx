import "./globals.css";
import { ReactNode } from "react";

export const metadata = {
  title: "Med API Prototype",
  description: "Record visit, summarize, build FHIR, call CDSS, show guidance"
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen" style={{ background: "#FAF6D4", color: "#06340A" }}>
        <header style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 16, marginBottom: 16 }}>
          <img src="logo.png" alt="CDSS Logo" style={{ height: 192, width: "auto" }} />
        </header>
        <div style={{ maxWidth: 960, margin: "0 auto", padding: 24 }}>{children}</div>
      </body>
    </html>
  );
}
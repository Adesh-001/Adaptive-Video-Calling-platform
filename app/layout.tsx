import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PulseCare | Adaptive Telemedicine Platform",
  description: "Next-generation telemedicine engine built for low-bandwidth rural connectivity using WebRTC RTCDataChannel adaptive canvas snapshots.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased selection:bg-sky-500 selection:text-white">
        <div className="relative min-h-screen flex flex-col">
          {children}
        </div>
      </body>
    </html>
  );
}

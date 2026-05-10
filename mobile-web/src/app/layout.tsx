import type { Metadata } from "next";
import "./globals.css";
import MobileDeviceHint from "@/components/MobileDeviceHint";

export const metadata: Metadata = {
  title: "AlumniConnect Mobile Web",
  description: "Mobile-first web client for AlumniConnect members",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <MobileDeviceHint />
        {children}
      </body>
    </html>
  );
}

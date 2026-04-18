import type { Metadata } from "next";
import { Inter, Manrope } from "next/font/google";

import { PwaRegister } from "@/components/pwa-register";
import { publicEnv } from "@/lib/env";
import { cn } from "@/lib/utils";

import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter"
});

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope"
});

export const metadata: Metadata = {
  metadataBase: new URL("http://localhost:3000"),
  title: {
    default: publicEnv.NEXT_PUBLIC_APP_NAME,
    template: `%s | ${publicEnv.NEXT_PUBLIC_APP_NAME}`
  },
  description: "Self-hosted subscription manager with dashboard, calendar, reminders, and multi-currency reporting.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/favicon.svg",
    apple: "/icon-192.svg"
  }
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="de">
      <body className={cn(inter.variable, manrope.variable)}>
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}

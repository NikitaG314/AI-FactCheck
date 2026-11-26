import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "factcheck-ai",
  description: "AI-powered claim verification with cited evidence",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-background font-sans antialiased">
        {children}
      </body>
    </html>
  );
}

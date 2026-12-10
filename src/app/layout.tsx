import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Inter, Caveat, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const caveat = Caveat({
  subsets: ["latin"],
  variable: "--font-caveat",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Alma · Verified Alumni Mentorship Platform",
  description: "A considered mentoring network for students, alumni, and the teams who make meaningful connections possible.",
  icons: {
    icon: [
      { url: "/favicon.ico?v=4", sizes: "any" },
      { url: "/lpu-tab-logo.png?v=4", type: "image/png" },
    ],
    shortcut: "/favicon.ico?v=4",
    apple: [
      { url: "/lpu-tab-logo.png?v=4" },
    ],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      style={{ colorScheme: "light" }}
      className={`h-full bg-background antialiased scroll-smooth ${plusJakarta.variable} ${inter.variable} ${caveat.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-full flex flex-col font-sans text-slate-600 bg-background">
        {children}
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import { InstallShell } from "@/components/InstallShell";
import "./globals.css";
export const metadata: Metadata = {
  title: "The Warden’s Journal",
  description: "A private illustrated field journal",
  icons: {icon:"/icons/journal-192.png",apple:"/icons/journal-192.png"},
};
export const viewport: Viewport = {width:"device-width",initialScale:1,viewportFit:"cover",themeColor:"#14232c"};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><InstallShell/>{children}</body></html>;
}

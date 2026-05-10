import localFont from "next/font/local";
import "./app.css";
import "goey-toast/styles.css";
import AppToaster from "@/components/AppToaster";
import DesktopDeviceHint from "@/components/DesktopDeviceHint";

const appFont = localFont({
  src: [
    { path: "./fonts/MiSans/MiSans-Thin.otf", weight: "100", style: "normal" },
    { path: "./fonts/MiSans/MiSans-ExtraLight.otf", weight: "200", style: "normal" },
    { path: "./fonts/MiSans/MiSans-Light.otf", weight: "300", style: "normal" },
    { path: "./fonts/MiSans/MiSans-Normal.otf", weight: "350", style: "normal" },
    { path: "./fonts/MiSans/MiSans-Regular.otf", weight: "400", style: "normal" },
    { path: "./fonts/MiSans/MiSans-Medium.otf", weight: "500", style: "normal" },
    { path: "./fonts/MiSans/MiSans-Semibold.otf", weight: "600", style: "normal" },
    { path: "./fonts/MiSans/MiSans-Demibold.otf", weight: "650", style: "normal" },
    { path: "./fonts/MiSans/MiSans-Bold.otf", weight: "700", style: "normal" },
    { path: "./fonts/MiSans/MiSans-Heavy.otf", weight: "900", style: "normal" },
  ],
  display: "swap",
});

export const metadata = {
  title: "AlumniConnect",
  description: "Scale your alumni network with dynamic mentorship circles",
};

/**
 * Wrap every route with the global app font, desktop usage hint,
 * and shared toast container.
 */
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className={appFont.className}>
        <DesktopDeviceHint />
        {children}
        <AppToaster />
      </body>
    </html>
  );
}

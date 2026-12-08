"use client";

import { useTheme } from "next-themes";
import { Toaster as Sonner } from "sonner";

export function Toaster(props) {
  const { theme = "system" } = useTheme();
  return <Sonner theme={theme} richColors position="bottom-right"
    // Clear of the phone and chat button at the bottom right and the icons it opens into (quick-dock.jsx).
    offset={{ bottom: "8.75rem", right: "1.25rem" }} mobileOffset={{ bottom: "8.75rem" }} {...props} />;
}

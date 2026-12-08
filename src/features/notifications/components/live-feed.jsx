"use client";

import { useEffect } from "react";
import { startLive } from "@/features/notifications/live";

/** Opens the signed-in person's live feed (live.js) for as long as the workspace is on screen. */
export default function LiveFeed({ userId }) {
  useEffect(() => startLive(userId), [userId]);
  return null;
}

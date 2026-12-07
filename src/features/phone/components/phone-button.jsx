"use client";

import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePhone } from "@/features/phone/phone";

/**
 * The phone pad from any page (Sean, Dec 2026: "What do we use to open the phone pad if we need to make a call
 * outside of a lead record. Can there be a phone pad icon on the dashboard that opens it?"): in the top bar, for those
 * who have the phone (staff); opens it on the keypad, no number in it.
 */
export default function PhoneButton() {
  const phone = usePhone();
  if (!phone) return null;
  return (
    <Button variant="outline" size="icon" aria-label="Open the phone" title="Phone" data-phone-button
      onClick={() => phone.openPhone({})}>
      <Phone className="size-4" />
    </Button>
  );
}

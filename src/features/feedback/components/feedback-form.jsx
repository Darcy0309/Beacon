"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Field, Select, formHelpers } from "@/components/ui/field";
import SectionHeader from "@/components/shared/section-header";
import { cn } from "@/lib/utils";
import { submitFeedback } from "@/features/feedback/actions";

const EMPTY = { ok: false, data: null, error: null, fieldErrors: null, values: null };
const WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

/** 1 to 5 stars, as radio buttons: arrow keys move between them. */
function StarPicker({ value, onChange, invalid }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div className="flex items-center gap-3">
      <div role="radiogroup" aria-label="Rating" aria-invalid={invalid} className="flex gap-1" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((i) => (
          <label key={i} className="cursor-pointer rounded p-0.5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/50"
            onMouseEnter={() => setHover(i)}>
            <input type="radio" name="rating" value={i} checked={value === i} onChange={() => onChange(i)}
              className="sr-only" aria-label={`${i} star${i > 1 ? "s" : ""}, ${WORDS[i]}`} data-feedback-star={i} />
            <Star className={cn("size-7 transition-colors", i <= shown ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40")} />
          </label>
        ))}
      </div>
      <span className="text-sm text-muted-foreground" aria-hidden>{WORDS[shown]}</span>
    </div>
  );
}

export default function FeedbackForm({ natures }) {
  const [state, formAction, pending] = useActionState(submitFeedback, EMPTY);
  const { fe, invalid, dv } = formHelpers(state, null);
  const [rating, setRating] = useState(0);
  const formRef = useRef(null);
  const router = useRouter();

  useEffect(() => {
    if (state?.ok) {
      toast.success("Thanks! Your feedback was sent.");
      formRef.current?.reset();
      setRating(0);
      router.refresh();
    } else if (state?.error) {
      toast.error(state.error);
      if (state.values?.rating) setRating(Number(state.values.rating));
    }
  }, [state, router]);

  return (
    <Card data-feedback-form>
      <SectionHeader label="Leave Feedback" icon={Star} />
      <form ref={formRef} action={formAction} noValidate className="space-y-4 p-5">
        <p className="text-sm text-muted-foreground">How are we doing? Rate your experience and tell us what's going well or what we can do better.</p>
        <Field label="Your rating" required error={fe("rating")}>
          <StarPicker value={rating} onChange={setRating} invalid={invalid("rating")} />
        </Field>
        <Field label="What it's about" required error={fe("nature_id")} className="max-w-sm">
          <Select name="nature_id" defaultValue={dv("nature_id")} aria-invalid={invalid("nature_id")} data-feedback-topic>
            <option value="">Choose a topic</option>
            {natures.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
        </Field>
        <Field label="Comments" error={fe("content")}>
          <Textarea name="content" rows={4} maxLength={2000} defaultValue={dv("content")} aria-invalid={invalid("content")}
            placeholder="Tell us more" data-feedback-comment />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="share_ok" defaultChecked={Boolean(dv("share_ok", false))} className="mt-0.5 size-4 accent-[var(--primary)]"
            data-feedback-share />
          <span>Signature Marketing may share my rating and comments publicly, such as on their website.</span>
        </label>
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={pending}>{pending ? "Sending…" : "Send feedback"}</Button>
        </div>
      </form>
    </Card>
  );
}

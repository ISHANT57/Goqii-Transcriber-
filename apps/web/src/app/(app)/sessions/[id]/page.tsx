"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { useApi } from "@/lib/api";
import { usePolling } from "@/lib/usePolling";
import type { SessionDetail } from "@/lib/api-types";
import type { SessionStatus } from "@gooqi/shared";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/badge";

// Code-split the two heavy, mutually-exclusive views: only one renders per
// status, so shipping both in the route's initial JS is wasted bytes. The
// editor in particular (autosave, drug-safety, prescription grid) is large.
const editorFallback = (
  <div className="space-y-4">
    <Skeleton className="h-8 w-48" />
    <Skeleton className="h-64 w-full" />
  </div>
);
const ReviewEditor = dynamic(
  () => import("@/components/review/ReviewEditor").then((m) => m.ReviewEditor),
  { loading: () => editorFallback },
);
const ReadOnlyView = dynamic(
  () => import("@/components/review/ReadOnlyView").then((m) => m.ReadOnlyView),
  { loading: () => editorFallback },
);

const PROCESSING: SessionStatus[] = [
  "audio_uploaded",
  "transcribing",
  "generating_note",
];
const FAILED: SessionStatus[] = ["transcription_failed", "note_failed"];
// Statuses that can still change without user action on this page — includes
// "recording" (e.g. a second tab, or navigating back from history mid-visit)
// in addition to PROCESSING, matching sessions/page.tsx's own polling set.
// Without "recording" here, opening this page during an in-progress
// recording froze on the static "still recording" card forever, even after
// the recording finished elsewhere.
const POLLING_STATUSES: SessionStatus[] = ["recording", ...PROCESSING];

/**
 * A note that finished generating, but whose prescriptions and/or vitals
 * sub-step failed (most commonly a transient LLM rate limit) — status never
 * leaves "draft" for this, so it's invisible to the FAILED banner above
 * unless checked separately. See POST /api/sessions/:id/retry's matching
 * check in apps/api/src/routes/sessions.ts.
 */
function hasPartialExtractionFailure(s: SessionDetail): boolean {
  return (
    s.status === "draft" &&
    !!s.failure_reason &&
    (s.failure_reason.includes("prescriptions_extraction_failed") ||
      s.failure_reason.includes("vitals_extraction_failed"))
  );
}

export default function SessionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { request } = useApi();
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  // Extraction retries run async on the job queue, not synchronously in the
  // POST response — poll for a bit afterward so a fixed Rx/vitals tab
  // appears without the doctor having to manually refresh.
  const [pollingExtractionRetry, setPollingExtractionRetry] = useState(false);
  const extractionRetryTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await request<SessionDetail | { session: SessionDetail }>(
        `/api/sessions/${id}`,
      );
      const s = "session" in data ? data.session : data;
      setSession(s);
      setError(null);
      return s;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load session.");
      return null;
    }
  }, [id, request]);

  useEffect(() => {
    void load();
  }, [load]);

  // Poll while the session is in a state that can still change (processing,
  // recording, or a just-triggered extraction retry — that last one is async
  // on the job queue, so the fix doesn't appear until a poll picks it up).
  usePolling({
    enabled:
      session != null &&
      (POLLING_STATUSES.includes(session.status) || pollingExtractionRetry),
    onPoll: load,
  });

  // Stop polling once the retry resolves (success clears failure_reason) —
  // or after a fixed timeout below if it doesn't, so a still-failing retry
  // (e.g. the quota limit hasn't reset yet) doesn't poll forever.
  useEffect(() => {
    if (session && pollingExtractionRetry && !hasPartialExtractionFailure(session)) {
      setPollingExtractionRetry(false);
      if (extractionRetryTimeoutRef.current) clearTimeout(extractionRetryTimeoutRef.current);
    }
  }, [session, pollingExtractionRetry]);

  useEffect(() => {
    return () => {
      if (extractionRetryTimeoutRef.current) clearTimeout(extractionRetryTimeoutRef.current);
    };
  }, []);

  async function retry() {
    if (!session) return;
    setRetrying(true);
    try {
      // Re-trigger the failed stage. A rejection here (e.g. 409 "not in a
      // retryable state") must reach the user — silently swallowing it left
      // a stuck failed session with the button just stopping its spinner and
      // no explanation of what happened.
      await request(`/api/sessions/${id}/retry`, { method: "POST" });
      setError(null);
      if (hasPartialExtractionFailure(session)) {
        // Enqueued, not applied yet — poll for up to 45s (comfortably past
        // the job queue's own retry/backoff window) for the result to land.
        setPollingExtractionRetry(true);
        if (extractionRetryTimeoutRef.current) clearTimeout(extractionRetryTimeoutRef.current);
        extractionRetryTimeoutRef.current = setTimeout(() => setPollingExtractionRetry(false), 45_000);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to retry.");
    } finally {
      setRetrying(false);
    }
  }

  if (error && !session) {
    return (
      <Card>
        <CardBody className="space-y-3">
          <p className="flex items-center gap-2 text-sm text-destructive">
            <AlertCircle className="size-4" />
            {error}
          </p>
          <Button variant="secondary" onClick={() => load()}>
            <RefreshCw className="size-4" />
            Retry
          </Button>
        </CardBody>
      </Card>
    );
  }

  if (!session) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const { status } = session;

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex items-center gap-3 print:hidden">
        <h1 className="text-2xl font-semibold tracking-tight">
          {session.patient_name || "Session"}
        </h1>
        <StatusBadge status={status} />
      </div>

      {status === "recording" && (
        <Card>
          <CardBody>
            <p className="text-sm text-muted-foreground">
              This session is still recording. Return to the recording tab to
              finish it.
            </p>
          </CardBody>
        </Card>
      )}

      {PROCESSING.includes(status) && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Loader2 className="size-4 animate-spin text-primary" />
              Processing…
            </CardTitle>
          </CardHeader>
          <CardBody className="space-y-3">
            <ProcessingSteps status={status} />
            <p className="text-xs text-muted-foreground">
              This page refreshes automatically.
            </p>
          </CardBody>
        </Card>
      )}

      {FAILED.includes(status) && (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <AlertCircle className="size-4" />
              {status === "transcription_failed"
                ? "Transcription failed"
                : "Note generation failed"}
            </CardTitle>
          </CardHeader>
          <CardBody className="space-y-3">
            {session.failure_reason && (
              <p className="text-sm text-muted-foreground">
                {session.failure_reason}
              </p>
            )}
            {error && (
              <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}
            <Button onClick={retry} loading={retrying}>
              <RefreshCw className="size-4" />
              {retrying ? "Retrying…" : "Retry"}
            </Button>
          </CardBody>
        </Card>
      )}

      {status === "draft" && hasPartialExtractionFailure(session) && (
        <Card className="border-warning/40">
          <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" />
              <div>
                <p className="text-sm font-medium">
                  {session.failure_reason?.includes("prescriptions_extraction_failed") &&
                  session.failure_reason?.includes("vitals_extraction_failed")
                    ? "Prescriptions and vitals weren't extracted automatically."
                    : session.failure_reason?.includes("vitals_extraction_failed")
                      ? "Vitals weren't extracted automatically."
                      : "Prescriptions weren't extracted automatically."}
                </p>
                <p className="text-xs text-muted-foreground">
                  The note itself generated fine — this was a temporary issue with the extraction step
                  (often a rate limit). You can add them manually below, or retry the extraction.
                </p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={retry}
              loading={retrying || pollingExtractionRetry}
              className="shrink-0"
            >
              <RefreshCw className="size-4" />
              {retrying ? "Retrying…" : pollingExtractionRetry ? "Waiting for result…" : "Retry extraction"}
            </Button>
          </CardBody>
        </Card>
      )}

      {status === "draft" && <ReviewEditor sessionId={id} onFinalised={load} />}

      {status === "final" && (
        <ReadOnlyView
          sessionId={id}
          patientName={session.patient_name ?? null}
          visitDate={session.started_at ?? session.created_at ?? null}
        />
      )}

      {status === "abandoned" && (
        <Card>
          <CardBody>
            <p className="text-sm text-muted-foreground">
              This session was abandoned.
            </p>
          </CardBody>
        </Card>
      )}
    </div>
  );
}

function ProcessingSteps({ status }: { status: SessionStatus }) {
  const steps: { key: SessionStatus; label: string }[] = [
    { key: "audio_uploaded", label: "Preparing audio" },
    { key: "transcribing", label: "Transcribing the consultation" },
    { key: "generating_note", label: "Generating the clinical note" },
  ];
  const order: SessionStatus[] = [
    "audio_uploaded",
    "transcribing",
    "generating_note",
  ];
  const current = order.indexOf(status);

  return (
    <ol className="space-y-2">
      {steps.map((s, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={s.key} className="flex items-center gap-3 text-sm">
            {done ? (
              <span className="flex size-5 items-center justify-center rounded-full bg-success text-success-foreground">
                ✓
              </span>
            ) : active ? (
              <Loader2 className="size-5 animate-spin text-primary" />
            ) : (
              <span className="size-5 rounded-full border border-border" />
            )}
            <span
              className={
                active
                  ? "font-medium"
                  : done
                    ? "text-muted-foreground line-through"
                    : "text-muted-foreground"
              }
            >
              {s.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

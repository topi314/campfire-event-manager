import type { LiveEvent } from "~/types";
import { addMinutesToLocal, localDateTimeDiffMs } from "~/utils/datetime";

export type MeetupSchedule = {
  category: string;
  eventTime: string;
  eventEndTime: string;
};

export type MeetupScheduleRequest = {
  timeZone?: string;
  /** Optional YYYY-MM-DD to pin the calendar day (edit flow). */
  date?: string;
  startTime?: string;
  endTime?: string;
  liveEvent?: Pick<
    LiveEvent,
    "eventName" | "startTimestamp" | "endTimestamp" | "localStartTime" | "localEndTime"
  > | null;
};

/** Campfire accepts meetups up to an hour before / after the live event's play hours. */
export const LIVE_EVENT_WINDOW_SLACK_MINUTES = 60;

/** Live-event window widened by the slack Campfire allows. */
export function liveEventWindowBounds(
  windowStart?: string | null,
  windowEnd?: string | null,
): { start: string; end: string } | null {
  if (!windowStart || !windowEnd) return null;
  return {
    start: addMinutesToLocal(windowStart, -LIVE_EVENT_WINDOW_SLACK_MINUTES),
    end: addMinutesToLocal(windowEnd, LIVE_EVENT_WINDOW_SLACK_MINUTES),
  };
}

/** Server-provided live-event window (plus slack). Missing bounds skip the check. */
export function isWithinLiveEventWindow(
  eventTime: string,
  eventEndTime: string,
  windowStart?: string | null,
  windowEnd?: string | null,
): boolean {
  const bounds = liveEventWindowBounds(windowStart, windowEnd);
  if (!bounds) return true;
  const startOk = localDateTimeDiffMs(bounds.start, eventTime);
  const endOk = localDateTimeDiffMs(eventEndTime, bounds.end);
  if (startOk == null || endOk == null) return true;
  return startOk >= 0 && endOk >= 0;
}

/** Resolve meetup wall-clock times on the server (category defaults, live-event day). */
export async function fetchMeetupSchedule(
  api: <T>(path: string, init?: RequestInit) => Promise<T>,
  req: MeetupScheduleRequest,
): Promise<MeetupSchedule> {
  return api<MeetupSchedule>("/api/campfire/meetup-schedule", {
    method: "POST",
    body: JSON.stringify({
      timeZone: req.timeZone || undefined,
      date: req.date || undefined,
      startTime: req.startTime || undefined,
      endTime: req.endTime || undefined,
      liveEvent: req.liveEvent
        ? {
            eventName: req.liveEvent.eventName,
            startTimestamp: req.liveEvent.startTimestamp,
            endTimestamp: req.liveEvent.endTimestamp,
            localStartTime: req.liveEvent.localStartTime,
            localEndTime: req.liveEvent.localEndTime,
          }
        : undefined,
    }),
  });
}

/** Meetups stay editable for this long after they end. */
export const EDIT_AFTER_END_MINUTES = 60;

/** True when the meetup ended, but no longer ago than EDIT_AFTER_END_MINUTES. */
export function isRecentlyEnded(
  ev: { eventEndTime?: string | null },
  now = Date.now(),
): boolean {
  if (!ev.eventEndTime) return false;
  const end = Date.parse(ev.eventEndTime);
  if (!Number.isFinite(end) || end > now) return false;
  return now - end <= EDIT_AFTER_END_MINUTES * 60_000;
}

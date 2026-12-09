// Scheduled jobs. The outbox sweep fails deliveries that got stuck pending (PLAN.md N6: never silent).
import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("fail stuck outbox rows", { minutes: 5 }, internal.outbox.sweepStale, {});

export default crons;

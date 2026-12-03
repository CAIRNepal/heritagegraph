import { dummyRecordSource } from "@/data/dummy-record-source";

import type { RecordSource } from "./record-source";

/** The single place the app chooses its record source. Swap for the live API here. */
export const recordSource: RecordSource = dummyRecordSource;

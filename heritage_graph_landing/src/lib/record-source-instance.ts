import { apiRecordSource } from "@/lib/api-record-source";

import type { RecordSource } from "./record-source";

/** The single place the app chooses its record source: the backend's public catalog. */
export const recordSource: RecordSource = apiRecordSource;

/** Whole-database jobs for Settings > Data (SPEC.md section 8). */
export interface MaintenanceRepository {
  /** Every table's rows, keyed by table name. */
  exportAll(): Promise<Record<string, unknown[]>>;
}

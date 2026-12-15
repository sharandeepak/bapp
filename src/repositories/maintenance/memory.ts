import type { MaintenanceRepository } from './index';

export class MemoryMaintenanceRepository implements MaintenanceRepository {
  async exportAll(): Promise<Record<string, unknown[]>> {
    return {};
  }
}

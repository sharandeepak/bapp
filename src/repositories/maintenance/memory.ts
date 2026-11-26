import type { MaintenanceRepository } from './index';

export class MemoryMaintenanceRepository implements MaintenanceRepository {
  resets = 0;

  async exportAll(): Promise<Record<string, unknown[]>> {
    return {};
  }

  async resetAll(): Promise<void> {
    this.resets += 1;
  }
}

export type AdminMode = "main" | "demo";

export class AdminModeStore {
  private readonly modes = new Map<string, AdminMode>();

  constructor(private readonly adminChatId?: string) {}

  get(): AdminMode {
    if (!this.adminChatId) {
      return "main";
    }
    return this.modes.get(this.adminChatId) ?? "main";
  }

  set(mode: AdminMode): void {
    if (this.adminChatId) {
      this.modes.set(this.adminChatId, mode);
    }
  }
}

import type { BotLogger } from "./service";
import type { TelegramUpdatesSource } from "./api";
import type { TelegramUpdate } from "./types";

export class TelegramPoller {
  private running = false;
  private offset = 0;

  constructor(
    private readonly source: TelegramUpdatesSource,
    private readonly handleUpdate: (update: TelegramUpdate) => Promise<void>,
    private readonly logger: BotLogger,
    private readonly sleep = (ms: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ) {}

  async start(): Promise<void> {
    this.running = true;

    while (this.running) {
      try {
        const updates = await this.source.getUpdates(this.offset, 25);

        for (const update of updates) {
          await this.handleUpdate(update);
          this.offset = update.update_id + 1;
        }
      } catch (error) {
        this.logger.error("Error en el polling de Telegram", error);
        await this.sleep(3000);
      }
    }
  }

  stop(): void {
    this.running = false;
  }
}

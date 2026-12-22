PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`wallet_id` text NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`amount` integer NOT NULL,
	`period_key` text NOT NULL,
	`occurred_at` text NOT NULL,
	`resolved_at` text,
	`source` text NOT NULL,
	`verification` text,
	`merchant_upi_id` text,
	`merchant_name` text,
	`merchant_mcc` text,
	`upi_ref` text,
	`sms_id` text,
	`note` text,
	`overspend` integer DEFAULT false NOT NULL,
	`subscription_id` text,
	`subscription_charge_on` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`wallet_id`) REFERENCES `wallets`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "entries_kind" CHECK("__new_entries"."kind" in ('credit', 'expire', 'debit', 'adjust')),
	CONSTRAINT "entries_status" CHECK("__new_entries"."status" in ('pending', 'confirmed', 'cancelled')),
	CONSTRAINT "entries_source" CHECK("__new_entries"."source" in ('cycle', 'qr', 'manual', 'sms', 'notification', 'email', 'subscription')),
	CONSTRAINT "entries_verification" CHECK("__new_entries"."verification" is null or "__new_entries"."verification" in ('sms', 'email', 'notification', 'auto', 'manual')),
	CONSTRAINT "entries_amount" CHECK("__new_entries"."kind" = 'adjust' or "__new_entries"."amount" >= 0)
);
--> statement-breakpoint
INSERT INTO `__new_entries`("id", "wallet_id", "kind", "status", "amount", "period_key", "occurred_at", "resolved_at", "source", "verification", "merchant_upi_id", "merchant_name", "merchant_mcc", "upi_ref", "sms_id", "note", "overspend", "subscription_id", "subscription_charge_on", "created_at", "updated_at", "deleted_at") SELECT "id", "wallet_id", "kind", "status", "amount", "period_key", "occurred_at", "resolved_at", "source", "verification", "merchant_upi_id", "merchant_name", "merchant_mcc", "upi_ref", "sms_id", "note", "overspend", "subscription_id", "subscription_charge_on", "created_at", "updated_at", "deleted_at" FROM `entries`;--> statement-breakpoint
DROP TABLE `entries`;--> statement-breakpoint
ALTER TABLE `__new_entries` RENAME TO `entries`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `entries_wallet_occurred` ON `entries` (`wallet_id`,`occurred_at`,`id`);--> statement-breakpoint
CREATE INDEX `entries_occurred` ON `entries` (`occurred_at`,`id`);--> statement-breakpoint
CREATE INDEX `entries_status_created` ON `entries` (`status`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `entries_cycle_once` ON `entries` (`wallet_id`,`kind`,`period_key`) WHERE kind in ('credit', 'expire');--> statement-breakpoint
CREATE UNIQUE INDEX `entries_upi_ref` ON `entries` (`upi_ref`) WHERE upi_ref is not null;--> statement-breakpoint
CREATE INDEX `entries_subscription` ON `entries` (`subscription_id`,`subscription_charge_on`);--> statement-breakpoint
CREATE UNIQUE INDEX `entries_expected_once` ON `entries` (`subscription_id`,`subscription_charge_on`) WHERE source = 'subscription';
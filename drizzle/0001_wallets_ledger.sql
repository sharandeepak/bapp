CREATE TABLE `bank_sms` (
	`id` text PRIMARY KEY NOT NULL,
	`received_at` text NOT NULL,
	`sender` text NOT NULL,
	`amount` integer NOT NULL,
	`payee_upi_id` text,
	`payee_name` text,
	`upi_ref` text,
	`status` text NOT NULL,
	`entry_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`entry_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "bank_sms_status" CHECK("bank_sms"."status" in ('matched', 'unassigned', 'assigned', 'ignored')),
	CONSTRAINT "bank_sms_amount" CHECK("bank_sms"."amount" > 0)
);
--> statement-breakpoint
CREATE INDEX `bank_sms_status_received` ON `bank_sms` (`status`,`received_at`);--> statement-breakpoint
CREATE TABLE `entries` (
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
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`wallet_id`) REFERENCES `wallets`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "entries_kind" CHECK("entries"."kind" in ('credit', 'expire', 'debit', 'adjust')),
	CONSTRAINT "entries_status" CHECK("entries"."status" in ('pending', 'confirmed', 'cancelled')),
	CONSTRAINT "entries_source" CHECK("entries"."source" in ('cycle', 'qr', 'manual', 'sms')),
	CONSTRAINT "entries_verification" CHECK("entries"."verification" is null or "entries"."verification" in ('sms', 'auto', 'manual')),
	CONSTRAINT "entries_amount" CHECK("entries"."kind" = 'adjust' or "entries"."amount" >= 0)
);
--> statement-breakpoint
CREATE INDEX `entries_wallet_occurred` ON `entries` (`wallet_id`,`occurred_at`,`id`);--> statement-breakpoint
CREATE INDEX `entries_occurred` ON `entries` (`occurred_at`,`id`);--> statement-breakpoint
CREATE INDEX `entries_status_created` ON `entries` (`status`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `entries_cycle_once` ON `entries` (`wallet_id`,`kind`,`period_key`) WHERE kind in ('credit', 'expire');--> statement-breakpoint
CREATE UNIQUE INDEX `entries_upi_ref` ON `entries` (`upi_ref`) WHERE upi_ref is not null;--> statement-breakpoint
CREATE TABLE `merchant_memory` (
	`upi_id` text PRIMARY KEY NOT NULL,
	`wallet_id` text NOT NULL,
	`last_name` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`wallet_id`) REFERENCES `wallets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `wallets` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`icon` text NOT NULL,
	`color_key` text NOT NULL,
	`category_tag` text,
	`monthly_amount` integer NOT NULL,
	`unused_money` text NOT NULL,
	`period` text DEFAULT 'monthly' NOT NULL,
	`is_system` integer DEFAULT false NOT NULL,
	`sort_order` integer NOT NULL,
	`archived_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	CONSTRAINT "wallets_color_key" CHECK("wallets"."color_key" in ('lavender', 'apricot', 'teal', 'lime', 'coral', 'sky', 'rose', 'sand')),
	CONSTRAINT "wallets_category_tag" CHECK("wallets"."category_tag" is null or "wallets"."category_tag" in ('food', 'groceries', 'entertainment', 'travel', 'shopping')),
	CONSTRAINT "wallets_monthly_amount" CHECK("wallets"."monthly_amount" >= 0),
	CONSTRAINT "wallets_unused_money" CHECK("wallets"."unused_money" in ('expire', 'carry')),
	CONSTRAINT "wallets_period" CHECK("wallets"."period" in ('monthly'))
);

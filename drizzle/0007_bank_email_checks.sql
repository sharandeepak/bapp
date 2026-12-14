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
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`wallet_id`) REFERENCES `wallets`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "entries_kind" CHECK("__new_entries"."kind" in ('credit', 'expire', 'debit', 'adjust')),
	CONSTRAINT "entries_status" CHECK("__new_entries"."status" in ('pending', 'confirmed', 'cancelled')),
	CONSTRAINT "entries_source" CHECK("__new_entries"."source" in ('cycle', 'qr', 'manual', 'sms', 'notification', 'email')),
	CONSTRAINT "entries_verification" CHECK("__new_entries"."verification" is null or "__new_entries"."verification" in ('sms', 'email', 'notification', 'auto', 'manual')),
	CONSTRAINT "entries_amount" CHECK("__new_entries"."kind" = 'adjust' or "__new_entries"."amount" >= 0)
);
--> statement-breakpoint
INSERT INTO `__new_entries`("id", "wallet_id", "kind", "status", "amount", "period_key", "occurred_at", "resolved_at", "source", "verification", "merchant_upi_id", "merchant_name", "merchant_mcc", "upi_ref", "sms_id", "note", "overspend", "created_at", "updated_at", "deleted_at") SELECT "id", "wallet_id", "kind", "status", "amount", "period_key", "occurred_at", "resolved_at", "source", "verification", "merchant_upi_id", "merchant_name", "merchant_mcc", "upi_ref", "sms_id", "note", "overspend", "created_at", "updated_at", "deleted_at" FROM `entries`;--> statement-breakpoint
DROP TABLE `entries`;--> statement-breakpoint
ALTER TABLE `__new_entries` RENAME TO `entries`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `entries_wallet_occurred` ON `entries` (`wallet_id`,`occurred_at`,`id`);--> statement-breakpoint
CREATE INDEX `entries_occurred` ON `entries` (`occurred_at`,`id`);--> statement-breakpoint
CREATE INDEX `entries_status_created` ON `entries` (`status`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `entries_cycle_once` ON `entries` (`wallet_id`,`kind`,`period_key`) WHERE kind in ('credit', 'expire');--> statement-breakpoint
CREATE UNIQUE INDEX `entries_upi_ref` ON `entries` (`upi_ref`) WHERE upi_ref is not null;--> statement-breakpoint
CREATE TABLE `__new_payment_signals` (
	`id` text PRIMARY KEY NOT NULL,
	`received_at` text NOT NULL,
	`sender` text NOT NULL,
	`amount` integer NOT NULL,
	`payee_upi_id` text,
	`payee_name` text,
	`upi_ref` text,
	`status` text NOT NULL,
	`entry_id` text,
	`source` text DEFAULT 'sms' NOT NULL,
	`app` text,
	`paired_id` text,
	`bank_id` text,
	`account_last4` text,
	`mailbox_id` text,
	`message_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	CONSTRAINT "payment_signals_status" CHECK("__new_payment_signals"."status" in ('matched', 'unassigned', 'assigned', 'ignored')),
	CONSTRAINT "payment_signals_amount" CHECK("__new_payment_signals"."amount" > 0),
	CONSTRAINT "payment_signals_source" CHECK("__new_payment_signals"."source" in ('sms', 'notification', 'email')),
	CONSTRAINT "payment_signals_app" CHECK("__new_payment_signals"."app" is null or "__new_payment_signals"."app" in ('gpay', 'phonepe', 'paytm', 'cred', 'bhim'))
);
--> statement-breakpoint
INSERT INTO `__new_payment_signals`("id", "received_at", "sender", "amount", "payee_upi_id", "payee_name", "upi_ref", "status", "entry_id", "source", "app", "paired_id", "bank_id", "account_last4", "mailbox_id", "message_id", "created_at", "updated_at", "deleted_at") SELECT "id", "received_at", "sender", "amount", "payee_upi_id", "payee_name", "upi_ref", "status", "entry_id", "source", "app", "paired_id", "bank_id", "account_last4", "mailbox_id", "message_id", "created_at", "updated_at", "deleted_at" FROM `payment_signals`;--> statement-breakpoint
DROP TABLE `payment_signals`;--> statement-breakpoint
ALTER TABLE `__new_payment_signals` RENAME TO `payment_signals`;--> statement-breakpoint
CREATE INDEX `payment_signals_status_received` ON `payment_signals` (`status`,`received_at`);--> statement-breakpoint
CREATE INDEX `payment_signals_received` ON `payment_signals` (`received_at`);--> statement-breakpoint
CREATE INDEX `payment_signals_upi_ref` ON `payment_signals` (`upi_ref`);
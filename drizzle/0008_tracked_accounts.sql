CREATE TABLE `tracked_accounts` (
	`bank_id` text NOT NULL,
	`account_last4` text NOT NULL,
	`state` text NOT NULL,
	`first_seen_at` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	PRIMARY KEY(`bank_id`, `account_last4`),
	CONSTRAINT "tracked_accounts_state" CHECK("tracked_accounts"."state" in ('tracked', 'ignored', 'undecided'))
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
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
	CONSTRAINT "payment_signals_status" CHECK("__new_payment_signals"."status" in ('matched', 'unassigned', 'assigned', 'ignored', 'held')),
	CONSTRAINT "payment_signals_amount" CHECK("__new_payment_signals"."amount" > 0),
	CONSTRAINT "payment_signals_source" CHECK("__new_payment_signals"."source" in ('sms', 'notification', 'email')),
	CONSTRAINT "payment_signals_app" CHECK("__new_payment_signals"."app" is null or "__new_payment_signals"."app" in ('gpay', 'phonepe', 'paytm', 'cred', 'bhim'))
);
--> statement-breakpoint
INSERT INTO `__new_payment_signals`("id", "received_at", "sender", "amount", "payee_upi_id", "payee_name", "upi_ref", "status", "entry_id", "source", "app", "paired_id", "bank_id", "account_last4", "mailbox_id", "message_id", "created_at", "updated_at", "deleted_at") SELECT "id", "received_at", "sender", "amount", "payee_upi_id", "payee_name", "upi_ref", "status", "entry_id", "source", "app", "paired_id", "bank_id", "account_last4", "mailbox_id", "message_id", "created_at", "updated_at", "deleted_at" FROM `payment_signals`;--> statement-breakpoint
DROP TABLE `payment_signals`;--> statement-breakpoint
ALTER TABLE `__new_payment_signals` RENAME TO `payment_signals`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `payment_signals_status_received` ON `payment_signals` (`status`,`received_at`);--> statement-breakpoint
CREATE INDEX `payment_signals_received` ON `payment_signals` (`received_at`);--> statement-breakpoint
CREATE INDEX `payment_signals_upi_ref` ON `payment_signals` (`upi_ref`);
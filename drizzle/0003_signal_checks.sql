PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_bank_sms` (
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
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	CONSTRAINT "bank_sms_status" CHECK("__new_bank_sms"."status" in ('matched', 'unassigned', 'assigned', 'ignored')),
	CONSTRAINT "bank_sms_amount" CHECK("__new_bank_sms"."amount" > 0),
	CONSTRAINT "bank_sms_source" CHECK("__new_bank_sms"."source" in ('sms', 'notification')),
	CONSTRAINT "bank_sms_app" CHECK("__new_bank_sms"."app" is null or "__new_bank_sms"."app" in ('gpay', 'phonepe', 'paytm', 'cred', 'bhim'))
);
--> statement-breakpoint
INSERT INTO `__new_bank_sms`("id", "received_at", "sender", "amount", "payee_upi_id", "payee_name", "upi_ref", "status", "entry_id", "source", "app", "paired_id", "created_at", "updated_at", "deleted_at") SELECT "id", "received_at", "sender", "amount", "payee_upi_id", "payee_name", "upi_ref", "status", "entry_id", "source", "app", "paired_id", "created_at", "updated_at", "deleted_at" FROM `bank_sms`;--> statement-breakpoint
DROP TABLE `bank_sms`;--> statement-breakpoint
ALTER TABLE `__new_bank_sms` RENAME TO `bank_sms`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `bank_sms_status_received` ON `bank_sms` (`status`,`received_at`);--> statement-breakpoint
CREATE INDEX `bank_sms_received` ON `bank_sms` (`received_at`);
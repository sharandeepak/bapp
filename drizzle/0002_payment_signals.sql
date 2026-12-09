CREATE TABLE `merchant_names` (
	`name_key` text PRIMARY KEY NOT NULL,
	`wallet_id` text NOT NULL,
	`last_name` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`wallet_id`) REFERENCES `wallets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `bank_sms` ADD `source` text DEFAULT 'sms' NOT NULL;--> statement-breakpoint
ALTER TABLE `bank_sms` ADD `app` text;--> statement-breakpoint
ALTER TABLE `bank_sms` ADD `paired_id` text;--> statement-breakpoint
CREATE INDEX `bank_sms_received` ON `bank_sms` (`received_at`);
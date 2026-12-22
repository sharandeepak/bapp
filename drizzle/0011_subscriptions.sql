CREATE TABLE `subscription_device` (
	`subscription_id` text NOT NULL,
	`charge_on` text NOT NULL,
	`reminders` text NOT NULL,
	`missed_at` text,
	`event_id` text,
	`event` text,
	`event_gone` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	PRIMARY KEY(`subscription_id`, `charge_on`)
);
--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`service_key` text,
	`state` text NOT NULL,
	`price` integer NOT NULL,
	`cycle` text NOT NULL,
	`charge_day` integer NOT NULL,
	`next_charge_on` text NOT NULL,
	`trial_ends_on` text,
	`pay_method` text NOT NULL,
	`upi_app` text,
	`wallet_id` text NOT NULL,
	`reminders_on` integer DEFAULT true NOT NULL,
	`reminders` text NOT NULL,
	`kept_charge_on` text,
	`cancelled_at` text,
	`cancel_checks` text,
	`source` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`wallet_id`) REFERENCES `wallets`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "subscriptions_state" CHECK("subscriptions"."state" in ('trial', 'active', 'cancelled')),
	CONSTRAINT "subscriptions_price" CHECK("subscriptions"."price" >= 0),
	CONSTRAINT "subscriptions_cycle" CHECK("subscriptions"."cycle" in ('weekly', 'monthly', 'quarterly', 'half_yearly', 'yearly')),
	CONSTRAINT "subscriptions_charge_day" CHECK("subscriptions"."charge_day" between 1 and 31),
	CONSTRAINT "subscriptions_pay_method" CHECK("subscriptions"."pay_method" in ('upi_autopay', 'card', 'app_store', 'other')),
	CONSTRAINT "subscriptions_upi_app" CHECK("subscriptions"."upi_app" is null or "subscriptions"."upi_app" in ('gpay', 'phonepe', 'paytm', 'cred', 'bhim')),
	CONSTRAINT "subscriptions_source" CHECK("subscriptions"."source" in ('manual', 'detected'))
);
--> statement-breakpoint
CREATE INDEX `subscriptions_next_charge` ON `subscriptions` (`next_charge_on`,`id`);--> statement-breakpoint
ALTER TABLE `entries` ADD `subscription_id` text;--> statement-breakpoint
ALTER TABLE `entries` ADD `subscription_charge_on` text;--> statement-breakpoint
CREATE INDEX `entries_subscription` ON `entries` (`subscription_id`,`subscription_charge_on`);--> statement-breakpoint
CREATE UNIQUE INDEX `entries_expected_once` ON `entries` (`subscription_id`,`subscription_charge_on`) WHERE source = 'subscription';
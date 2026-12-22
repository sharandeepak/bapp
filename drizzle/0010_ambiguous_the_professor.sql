PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_wallets` (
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
	CONSTRAINT "wallets_color_key" CHECK("__new_wallets"."color_key" in ('lavender', 'apricot', 'teal', 'lime', 'coral', 'sky', 'rose', 'sand')),
	CONSTRAINT "wallets_category_tag" CHECK("__new_wallets"."category_tag" is null or "__new_wallets"."category_tag" in ('food', 'groceries', 'entertainment', 'travel', 'shopping', 'bills', 'health')),
	CONSTRAINT "wallets_monthly_amount" CHECK("__new_wallets"."monthly_amount" >= 0),
	CONSTRAINT "wallets_unused_money" CHECK("__new_wallets"."unused_money" in ('expire', 'carry')),
	CONSTRAINT "wallets_period" CHECK("__new_wallets"."period" in ('monthly'))
);
--> statement-breakpoint
INSERT INTO `__new_wallets`("id", "name", "icon", "color_key", "category_tag", "monthly_amount", "unused_money", "period", "is_system", "sort_order", "archived_at", "created_at", "updated_at", "deleted_at") SELECT "id", "name", "icon", "color_key", "category_tag", "monthly_amount", "unused_money", "period", "is_system", "sort_order", "archived_at", "created_at", "updated_at", "deleted_at" FROM `wallets`;--> statement-breakpoint
DROP TABLE `wallets`;--> statement-breakpoint
ALTER TABLE `__new_wallets` RENAME TO `wallets`;--> statement-breakpoint
PRAGMA foreign_keys=ON;
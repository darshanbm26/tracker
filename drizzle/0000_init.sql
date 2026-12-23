CREATE TABLE `app_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `app_settings_live_key_unique` ON `app_settings` (`key`) WHERE "app_settings"."deleted_at" IS NULL;--> statement-breakpoint
CREATE TABLE `budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text NOT NULL,
	`amount_paise` integer NOT NULL,
	`is_active` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "budgets_amount_paise_check" CHECK(typeof("budgets"."amount_paise") = 'integer' AND "budgets"."amount_paise" > 0),
	CONSTRAINT "budgets_is_active_check" CHECK("budgets"."is_active" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budgets_active_category_unique` ON `budgets` (`category_id`) WHERE "budgets"."is_active" = 1 AND "budgets"."deleted_at" IS NULL;--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`color` text NOT NULL,
	`icon` text NOT NULL,
	`sort_order` integer NOT NULL,
	`is_archived` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	CONSTRAINT "categories_type_check" CHECK("categories"."type" IN ('credit', 'debit', 'both')),
	CONSTRAINT "categories_is_archived_check" CHECK("categories"."is_archived" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_live_name_type_unique` ON `categories` (lower("name"),`type`) WHERE "categories"."deleted_at" IS NULL;--> statement-breakpoint
CREATE TABLE `cycle_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`start_day` integer NOT NULL,
	`effective_from` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	CONSTRAINT "cycle_settings_start_day_check" CHECK("cycle_settings"."start_day" BETWEEN 1 AND 31),
	CONSTRAINT "cycle_settings_effective_from_check" CHECK("cycle_settings"."effective_from" >= 0)
);
--> statement-breakpoint
CREATE INDEX `cycle_settings_effective_from_idx` ON `cycle_settings` (`effective_from`);--> statement-breakpoint
CREATE TABLE `lending_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`direction` text NOT NULL,
	`amount_paise` integer NOT NULL,
	`occurred_at` integer NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "lending_entries_direction_check" CHECK("lending_entries"."direction" IN ('lent', 'received_back', 'borrowed', 'paid_back')),
	CONSTRAINT "lending_entries_amount_paise_check" CHECK(typeof("lending_entries"."amount_paise") = 'integer' AND "lending_entries"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE INDEX `lending_entries_person_occurred_at_idx` ON `lending_entries` (`person_id`,`occurred_at`);--> statement-breakpoint
CREATE TABLE `people` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`amount_paise` integer NOT NULL,
	`category_id` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`note` text,
	`payment_mode` text DEFAULT 'upi' NOT NULL,
	`linked_transaction_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`linked_transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "transactions_type_check" CHECK("transactions"."type" IN ('credit', 'debit')),
	CONSTRAINT "transactions_amount_paise_check" CHECK(typeof("transactions"."amount_paise") = 'integer' AND "transactions"."amount_paise" > 0),
	CONSTRAINT "transactions_payment_mode_check" CHECK("transactions"."payment_mode" IN ('upi', 'cash', 'card', 'bank', 'other')),
	CONSTRAINT "transactions_refund_link_check" CHECK("transactions"."linked_transaction_id" IS NULL OR ("transactions"."type" = 'credit' AND "transactions"."linked_transaction_id" <> "transactions"."id"))
);
--> statement-breakpoint
CREATE INDEX `transactions_occurred_at_idx` ON `transactions` (`occurred_at`);--> statement-breakpoint
CREATE INDEX `transactions_category_id_idx` ON `transactions` (`category_id`);--> statement-breakpoint
CREATE INDEX `transactions_linked_transaction_id_idx` ON `transactions` (`linked_transaction_id`);
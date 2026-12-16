CREATE TABLE `dot_campaigns` (
	`project_id` integer PRIMARY KEY NOT NULL,
	`principal` text NOT NULL,
	`assets_json` text NOT NULL,
	`state` text NOT NULL,
	`requested_concepts` integer NOT NULL,
	`preview_count` integer DEFAULT 0 NOT NULL,
	`error_code` text,
	`budget_day` text,
	`started_at` text,
	`finished_at` text,
	`claim_id` text,
	`claim_expires_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `studio_projects`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `dot_campaigns_budget_day_index` ON `dot_campaigns` (`budget_day`);--> statement-breakpoint
CREATE TABLE `dot_requests` (
	`principal` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`request_hash` text NOT NULL,
	`operation` text NOT NULL,
	`project_id` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `studio_projects`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dot_requests_principal_key_unique` ON `dot_requests` (`principal`,`idempotency_key`);
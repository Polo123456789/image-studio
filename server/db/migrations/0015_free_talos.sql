CREATE TABLE `studio_project_style_pauses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`creative_style_id` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `studio_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`creative_style_id`) REFERENCES `creative_styles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `studio_project_style_pauses_project_style_unique` ON `studio_project_style_pauses` (`project_id`,`creative_style_id`);
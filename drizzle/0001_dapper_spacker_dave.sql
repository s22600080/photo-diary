CREATE TABLE `diary_entries` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`takenAt` bigint NOT NULL,
	`dayKey` varchar(10) NOT NULL,
	`photoKey` varchar(512) NOT NULL,
	`photoWidth` int,
	`photoHeight` int,
	`place` varchar(200) NOT NULL DEFAULT '',
	`lat` double,
	`lng` double,
	`mood` varchar(32) NOT NULL DEFAULT '',
	`tagsJson` text NOT NULL,
	`note` text NOT NULL,
	`isSample` boolean NOT NULL DEFAULT false,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `diary_entries_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user_settings` (
	`userId` int NOT NULL,
	`demoSeeded` boolean NOT NULL DEFAULT false,
	`reminderEnabled` boolean NOT NULL DEFAULT false,
	`reminderHour` int NOT NULL DEFAULT 21,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `user_settings_userId` PRIMARY KEY(`userId`)
);
--> statement-breakpoint
CREATE INDEX `diary_user_taken_idx` ON `diary_entries` (`userId`,`takenAt`);--> statement-breakpoint
CREATE INDEX `diary_user_day_idx` ON `diary_entries` (`userId`,`dayKey`);
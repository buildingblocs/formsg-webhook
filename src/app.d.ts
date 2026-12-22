import type { Member } from '#lib/server/members.ts';

declare global {
	namespace App {
		interface Locals {
			member: Member | null;
		}
	}
}

export {};

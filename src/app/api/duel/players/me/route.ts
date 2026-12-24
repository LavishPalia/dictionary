import { forgetPlayer, renamePlayer } from '@/duel/server/players';

export const dynamic = 'force-dynamic';
export const PATCH = (req: Request) => renamePlayer(req);
export const DELETE = (req: Request) => forgetPlayer(req);

"""Give an existing account the admin role. Admin cannot be chosen at sign-up, so this is how a new install gets its first admin.

    docker compose exec api python -m app.make_admin you@firm.com        (from the repo root, on a Docker install)
    python scripts/dev.py make-admin you@firm.com                         (running from source)
"""
import asyncio
import sys

from sqlalchemy import select

from app.database.connection import SessionLocal, init_db
from app.database.models import User


async def main(email: str) -> int:
    async with SessionLocal() as db:
        user = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
        if not user:
            print(f"No account with email {email}. Create it in the web UI first.")
            return 1
        user.role = "admin"
        user.token_version += 1
        await db.commit()
        print(f"{email} is now an admin (sign in again to use it)")
        return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python -m app.make_admin EMAIL")
    init_db()
    sys.exit(asyncio.run(main(sys.argv[1])))

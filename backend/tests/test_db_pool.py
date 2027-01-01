import sys
import unittest
from unittest.mock import MagicMock, patch

from app.config import Settings
from app.db import Database


class PoolTests(unittest.TestCase):
    def setUp(self):
        self.db = Database(Settings(database_url="postgresql://localhost/momentum"))
        driver = MagicMock()
        self.factory = driver.ConnectionPool
        self.pool = self.factory.return_value.__enter__.return_value
        self.enterContext(patch.dict(sys.modules, {"psycopg_pool": driver, "psycopg.rows": MagicMock()}))

    def test_reuses_pool_and_borrows_once_per_transaction(self):
        with self.db.lifespan():
            with self.db.transaction() as tx:
                with tx.connection() as first, tx.connection() as second:
                    self.assertIs(first, second)
                    self.pool.connection.assert_called_once()
            with self.db.connection():
                pass
        self.factory.assert_called_once()
        options = self.factory.call_args.kwargs
        self.assertEqual((options["min_size"], options["max_size"]), (0, 4))
        self.assertIs(options["check"], self.factory.check_connection)
        self.assertIsNone(options["kwargs"]["prepare_threshold"])
        self.assertEqual(self.pool.connection.call_count, 2)
        self.factory.return_value.__exit__.assert_called_once()
        self.assertIsNone(self.db._pool)

    def test_startup_failure_propagates_to_rollback_and_closes_pool(self):
        checkout = self.pool.connection.return_value
        checkout.__enter__.return_value.execute.side_effect = RuntimeError("startup failed")
        with self.assertRaisesRegex(RuntimeError, "startup failed"):
            with self.db.lifespan():
                self.db.initialize()
        self.assertIs(checkout.__exit__.call_args.args[0], RuntimeError)
        self.factory.return_value.__exit__.assert_called_once()
        self.assertIsNone(self.db._pool)

from django.core.cache import cache
from django.test import TestCase


class LoginThrottleTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_too_many_attempts_are_blocked(self):
        from rest_framework.throttling import ScopedRateThrottle
        old = ScopedRateThrottle.THROTTLE_RATES  # класс читает ставки при импорте
        ScopedRateThrottle.THROTTLE_RATES = {**old, "login": "3/min"}
        try:
            codes = [self.client.post("/api/auth/login/", {"email": "x@y.z", "password": "bad"},
                                      content_type="application/json").status_code for _ in range(4)]
        finally:
            ScopedRateThrottle.THROTTLE_RATES = old
        self.assertEqual(codes[:3], [400, 400, 400])
        self.assertEqual(codes[3], 429)

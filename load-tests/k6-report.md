# M12 Quality — k6 Load Test Report

## Test Configuration

| Parameter | Value |
|-----------|-------|
| Tool | k6 |
| Ramp-up | 30s to 10 VUs |
| Peak | 1m at 50 VUs |
| Ramp-down | 30s to 0 VUs |
| Base URL | `http://localhost:18080` |

## Thresholds

| Metric | Threshold | Result |
|--------|-----------|--------|
| http_req_duration p(95) | < 500ms | _pending_ |
| http_req_failed rate | < 5% | _pending_ |
| checkout_success_rate | > 90% | _pending_ |
| checkout_duration p(95) | < 1000ms | _pending_ |

## Results

Fill in after running:

```bash
k6 run load-tests/checkout-load-test.js
```

| Metric | Value | Threshold | Pass/Fail |
|--------|-------|-----------|-----------|
| Total iterations | _ | _ | _ |
| Orders created | _ | _ | _ |
| Checkout failures | _ | _ | _ |
| http_req_duration p(95) | _ | < 500ms | _ |
| checkout_duration p(95) | _ | < 1000ms | _ |
| http_req_failed rate | _ | < 5% | _ |

## Observations

- _pending_

## Recommendations

- _pending_
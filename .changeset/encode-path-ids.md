---
'@onseason/distribution-api-sdk': patch
---

Security fix: IDs are now encoded in the request path. Before, an ID such as `../reservation` reached another route with your API key, so a server that passes a visitor's input as an ID (for example `/stays/:id`) let anyone read your bookings. An ID that is empty, `.` or `..` now throws `RequestValidationError`, and nothing is sent. Update now.

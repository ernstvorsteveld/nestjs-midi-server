# HTTP API Examples

Working `curl` examples matching [`src/api/midi-server-api.yaml`](../src/api/midi-server-api.yaml).

- Local development server: `http://localhost:3000`
- Docker Compose mapped server: `http://localhost:3010`

## Submit a Toggle Light Command (`POST /midi/flip`)

### `202 Accepted` — Mapped Button Identifier

Validates `buttonId` (integer `0..127`) and its active Button Mapping, records the Toggle Light Command with Command Status `PENDING`, schedules asynchronous toggling against the Philips Hue Bridge, and returns correlation metadata (`CommandAcceptedResponsePayload`).

```bash
curl -i -X POST http://localhost:3000/midi/flip \
  -H "Content-Type: application/json" \
  -d '{"buttonId": 64}'
```

Example response:

```http
HTTP/1.1 202 Accepted
Content-Type: application/json; charset=utf-8

{
  "commandId": "8c6d1b7a-9c83-4c4b-9e6a-5a9f2d8b41e0",
  "timestamp": "2026-01-15T10:30:00.000Z"
}
```

### `400 Bad Request` — Invalid Button Identifier

Rejected synchronously without recording a command or calling the Hue Bridge when `buttonId` is missing, blank, non-integer, or outside `0..127` inclusive (`ErrorResponsePayload`).

```bash
curl -i -X POST http://localhost:3000/midi/flip \
  -H "Content-Type: application/json" \
  -d '{"buttonId": 128}'
```

Example response:

```http
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{
  "errors": [
    {
      "errorCode": "INVALID_BUTTON_IDENTIFIER",
      "timestamp": "2026-01-15T10:30:00.000Z",
      "errorDescription": "Button identifier must be an integer between 0 and 127 inclusive"
    }
  ]
}
```

### `400 Bad Request` — Invalid Request Payload

Rejected synchronously when the JSON body is malformed, not a JSON object, or includes unknown extra properties (`additionalProperties: false`).

```bash
curl -i -X POST http://localhost:3000/midi/flip \
  -H "Content-Type: application/json" \
  -d '{"buttonId": 64, "extra": "unexpected"}'
```

Example response:

```http
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{
  "errors": [
    {
      "errorCode": "INVALID_REQUEST_PAYLOAD",
      "timestamp": "2026-01-15T10:30:00.000Z",
      "errorDescription": "Unknown request payload property(ies): extra."
    }
  ]
}
```

### `404 Not Found` — Unmapped Button Identifier

Rejected synchronously without recording a command or calling the Hue Bridge when `buttonId` is a valid integer (`0..127`) with no active Button Mapping in the loaded Light Catalog (`ErrorResponsePayload`).

```bash
curl -i -X POST http://localhost:3000/midi/flip \
  -H "Content-Type: application/json" \
  -d '{"buttonId": 99}'
```

Example response:

```http
HTTP/1.1 404 Not Found
Content-Type: application/json; charset=utf-8

{
  "errors": [
    {
      "errorCode": "BUTTON_MAPPING_NOT_FOUND",
      "timestamp": "2026-01-15T10:30:00.000Z",
      "errorDescription": "No active Button Mapping found for Button Identifier 99"
    }
  ]
}
```

## Submit an Adjust Light Intensity Command (`POST /midi/intensity`)

### `202 Accepted` — Increase Light Intensity

Validates `direction` (`INCREASE` or `DECREASE`) and confirms that a Dimmable Active Light is currently selected, records an Adjust Light Intensity Command targeting that Active Light with Command Status `PENDING`, schedules asynchronous brightness adjustment against the Philips Hue Bridge, and returns correlation metadata (`CommandAcceptedResponsePayload`).

```bash
curl -i -X POST http://localhost:3000/midi/intensity \
  -H "Content-Type: application/json" \
  -d '{"direction": "INCREASE"}'
```

Example response:

```http
HTTP/1.1 202 Accepted
Content-Type: application/json; charset=utf-8

{
  "commandId": "3d2f8e1c-7b41-4e92-a3d5-9f0a6c1e2b84",
  "timestamp": "2026-01-15T10:31:00.000Z"
}
```

### `202 Accepted` — Decrease Light Intensity

```bash
curl -i -X POST http://localhost:3000/midi/intensity \
  -H "Content-Type: application/json" \
  -d '{"direction": "DECREASE"}'
```

Example response:

```http
HTTP/1.1 202 Accepted
Content-Type: application/json; charset=utf-8

{
  "commandId": "9a1c4f2e-6d80-4b73-8f12-2e5c9a7d4b31",
  "timestamp": "2026-01-15T10:31:05.000Z"
}
```

### `400 Bad Request` — Invalid Intensity Direction

Rejected synchronously without recording a command or calling the Hue Bridge when `direction` is missing, blank, non-string, or not one of `INCREASE` / `DECREASE` (`ErrorResponsePayload`).

```bash
curl -i -X POST http://localhost:3000/midi/intensity \
  -H "Content-Type: application/json" \
  -d '{"direction": "UP"}'
```

Example response:

```http
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{
  "errors": [
    {
      "errorCode": "INVALID_INTENSITY_DIRECTION",
      "timestamp": "2026-01-15T10:31:00.000Z",
      "errorDescription": "Intensity direction must be either 'INCREASE' or 'DECREASE'"
    }
  ]
}
```

### `400 Bad Request` — Invalid Request Payload

Rejected synchronously when the JSON body is malformed, not a JSON object, or includes unknown extra properties (`additionalProperties: false`).

```bash
curl -i -X POST http://localhost:3000/midi/intensity \
  -H "Content-Type: application/json" \
  -d '{"direction": "INCREASE", "extra": "unexpected"}'
```

Example response:

```http
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{
  "errors": [
    {
      "errorCode": "INVALID_REQUEST_PAYLOAD",
      "timestamp": "2026-01-15T10:31:00.000Z",
      "errorDescription": "Unknown request payload property(ies): extra."
    }
  ]
}
```

### `409 Conflict` — No Active Light Selected

Rejected synchronously without recording a command or calling the Hue Bridge when no Hue Light has been switched `OFF -> ON` since startup (`ErrorResponsePayload`).

```bash
curl -i -X POST http://localhost:3000/midi/intensity \
  -H "Content-Type: application/json" \
  -d '{"direction": "INCREASE"}'
```

Example response:

```http
HTTP/1.1 409 Conflict
Content-Type: application/json; charset=utf-8

{
  "errors": [
    {
      "errorCode": "NO_ACTIVE_LIGHT_SELECTED",
      "timestamp": "2026-01-15T10:31:00.000Z",
      "errorDescription": "No Active Light is currently selected"
    }
  ]
}
```

### `409 Conflict` — Active Light Not Dimmable

Rejected synchronously without recording a command or calling the Hue Bridge when the currently selected Active Light is not a Dimmable Light (`ErrorResponsePayload`).

```bash
curl -i -X POST http://localhost:3000/midi/intensity \
  -H "Content-Type: application/json" \
  -d '{"direction": "DECREASE"}'
```

Example response:

```http
HTTP/1.1 409 Conflict
Content-Type: application/json; charset=utf-8

{
  "errors": [
    {
      "errorCode": "LIGHT_NOT_DIMMABLE",
      "timestamp": "2026-01-15T10:31:00.000Z",
      "errorDescription": "Active Light 'hue-plug-1' is not a Dimmable Light"
    }
  ]
}
```

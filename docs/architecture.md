# Architecture and communication

The dashboard and external API clients submit intents to a modular Worker. D1 holds durable application state. The Android app initiates outbound HTTPS requests and needs no publicly reachable port. Only the handset passes SMS to the carrier. These diagrams specify the target system; Part 2 implements the Worker and D1 flow, exercised with a simulated handset. Part 3 provides the native Kotlin client and a PowerShell operator console. Dashboard messaging controls follow in Part 4.

~~~mermaid
flowchart TD
 W["Next.js dashboard"] -->|Session cookie| A["Worker HTTP routes"]
 C["REST client"] -->|API key| A
 P["Android app"] -->|Device bearer token| A
 A --> V["Validation and authorization"]
 V --> M["Message and inbox services"]
 V --> R["Pairing, routing and leases"]
 V --> H["Device health and reporting"]
 M --> D[(Cloudflare D1)]
 R --> D
 H --> D
 P <--> J["Local journal and callback outbox"]
 P <--> S["Android telephony and SIM"]
 S <--> N["Carrier SMS infrastructure"]
 N <--> T["Recipient handset"]
~~~

### Ownership and trust

| Component | Owns |
|---|---|
| Web dashboard | User workflow, display, input feedback. Browser talks to its own HTTPS origin. |
| Worker | Credentials, tenant scope, limits, validation, routing, attempt transitions and reporting. |
| D1 | Authoritative state across worker invocations, deduplication and audit trail. |
| Android | Local permission decisions, selected SIM, durable operation journal, deferred synchronization. |
| Carrier | Network transmission and available status reports. Recipient network may omit reports. |

### Outgoing SMS sequence

~~~mermaid
sequenceDiagram
 participant W as Web or API
 participant B as Worker and D1
 participant P as Android
 participant S as Telephony
 W->>B: POST message with idempotency key
 B-->>W: 202 queued
 P->>B: Heartbeat and poll eligible jobs
 P->>B: Claim job and acquire attempt lease
 P->>P: Journal attempt and split into parts
 P->>B: Acknowledge dispatch intent with lease
 B-->>P: Commit dispatch fence
 P->>P: Persist one-time local invocation guard
 P->>S: Submit SMS parts once
 S-->>P: Per-part sent callbacks
 P->>B: Replay durable result events
 opt Carrier provides delivery reports
 S-->>P: Per-part delivery status
 P->>B: Report confirmed delivery status
 end
 W->>B: Read message history
~~~

The Android method returning is only a dispatch event. Successful sent callbacks for every part establish submitted. Positive terminal delivery reports for every part establish delivered. Missing, partial or intermediate reports do not establish delivery. Store callbacks independently to tolerate duplicates and out-of-order arrival.

### Incoming SMS sequence

~~~mermaid
sequenceDiagram
 participant S as Android telephony
 participant P as Broadcast receiver
 participant L as Local outbox
 participant B as Worker and D1
 participant W as Dashboard
 S->>P: Permitted SMS_RECEIVED broadcast
 P->>P: Decode PDUs and assemble message
 P->>L: Persist event with stable fingerprint
 L->>B: Upload event using device credential
 B-->>L: Acknowledge insert or identical replay
 W->>B: Read tenant inbox
 B-->>W: Sender, text, time and gateway
~~~

Enable incoming forwarding explicitly on the phone. Use a dedicated test SIM with consented peers to avoid copying unrelated personal messages or OTPs. The planned receiver should filter permitted senders before storing message bodies, retain pending work across restarts, and avoid body text in diagnostic logs.

### Errors, retries and device routing

~~~mermaid
flowchart TD
 A["Queued message"] --> C["Conditional claim"]
 C --> L["Claimed with expiring lease"]
 L -->|Expires before acknowledgement| R["Bounded backoff"]
 R -->|Attempts remain| A
 R -->|Limit reached| F["Failed"]
 L -->|Atomic acknowledgement| D["Dispatching"]
 D -->|Ambiguous send or missing callback| U["Unknown, review required"]
 D -->|All sent callbacks succeed| S["Submitted"]
 S -->|All parts confirmed| T["Delivered"]
~~~

A job list is advisory. Claim must repeat tenant, eligibility and state checks in the database write. The claim transaction records an attempt and chooses the eligible device by priority, oldest assignment and stable ID. The worker must reject claims by stale or revoked devices even if they already fetched a job list. One available phone always wins. With two phones, least-recent assignment rotates ties. Failover is safe only before the dispatch fence.

The lease expires after 90 seconds. Retry eligible pre-dispatch failures after min(300, 5 × 2^(attempt−1)) seconds with up to five claims. A lost acknowledgement response must be reconciled against the same attempt. A crash after persisting the invocation guard can leave an unsent message marked unknown. That cost avoids a possible duplicate transmission. D1 and the modem have no shared transaction. Automatic replay is appropriate for HTTP callback events, never for an ambiguous modem send.

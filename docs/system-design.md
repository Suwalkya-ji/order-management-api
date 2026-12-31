# Part 2: Reliable Shopify webhook processing

**Goal:** receive Shopify webhook events (such as `orders/create` and `products/update`) and process them reliably, even when a downstream service is briefly down. No event should be lost, and none should be processed twice.

![Architecture diagram: Shopify store sends a webhook to the Webhook Receiver, which verifies the HMAC signature, saves the event in MongoDB, adds a job to a Redis + BullMQ queue and replies 200 OK. A Worker picks up the job and calls an External Downstream Service. Failed jobs are retried with exponential backoff; after 5 tries they go to a Dead Letter Queue. A Recovery job re-queues events that were saved but never queued. Monitoring watches everything.](images/webhook-architecture.png)

## The core idea: store first, reply fast, process later

Shopify waits only a few seconds for a reply, and if it doesn't get a `200` it sends the webhook again. So the receiver does only the quick, safe steps and replies right away. The slow work (calling other services) happens later in a background worker. If a downstream service is down, events just wait in the queue. Nothing is lost.

## The components

| Component | Job |
|---|---|
| **Webhook Receiver** | A small Express endpoint that Shopify calls |
| **HMAC verification** | Checks the request really came from Shopify |
| **MongoDB** | Stores every event, so it can't be lost. The source of truth |
| **Redis + BullMQ** | The job queue between the receiver and the worker |
| **Worker** | Claims an event, does the real processing, marks it done |
| **Retry with exponential backoff** | Tries a failed job again, waiting longer each time |
| **Dead Letter Queue (DLQ)** | Holds jobs that kept failing, for a person to look at |
| **Recovery job** | Re-queues events that were saved but never made it into the queue |
| **Monitoring** | Tells us when something is going wrong |

Every event has a **status** in MongoDB: `received` → `processing` → `processed`, or `failed` if it ends up in the DLQ.

## 1. Receiving and storing events

When a webhook arrives, the receiver does four things:

1. **Verify the HMAC signature.** Shopify signs every webhook with a secret we share. We recompute the signature from the raw body and compare it with the `X-Shopify-Hmac-Sha256` header. If they don't match, reply `401` and stop.
2. **Save the event to MongoDB** in a `webhook_events` collection: the Shopify webhook id (`X-Shopify-Webhook-Id`), the topic, the payload, and status `received`.
3. **Add a job to the Redis + BullMQ queue**, using the webhook id as the job id.
4. **Reply `200 OK`**, within milliseconds.

**If MongoDB is down,** the receiver can't save the event, so it doesn't reply `200`. Shopify then retries the webhook later, and nothing is lost. We only say "got it" once the event is safely stored.

**If Redis is down** (or the receiver crashes between steps 2 and 3), the event is saved but has no job. The **Recovery job** fixes this: every minute it looks in MongoDB for events still `received` after 2 minutes and adds them to the queue again. It also catches events stuck in `processing` for more than 5 minutes (the worker crashed mid-job): it sets them back to `received` and re-queues them. Because MongoDB is the source of truth, a saved event always gets processed eventually.

## 2. Processing events and retrying failures

The **worker** takes a job from the queue and handles the event in three steps:

1. **Claim it atomically.** In one database operation, change the status from `received` to `processing`:

   ```js
   const event = await WebhookEvent.findOneAndUpdate(
     { webhookId, status: 'received' },        // only if nobody has claimed it
     { $set: { status: 'processing', claimedAt: new Date() } },
   );
   if (!event) return; // already processing or processed: skip
   ```

   MongoDB runs the check and the update together, so if two workers get the same event at the same moment, only one of them wins the claim. The other gets nothing back and skips.
2. **On success,** call the external downstream service, then set the status to `processed`.
3. **On failure,** set the status back to `received` and throw the error, so BullMQ retries the job and the next attempt can claim the event again.

When processing fails, for example because the downstream service is down or times out:

- **Retry with exponential backoff.** BullMQ puts the job back and tries again later, doubling the wait each time: 30 s, 1 min, 2 min, 4 min, up to **5 tries** in total. The growing gaps give a struggling service time to recover instead of hammering it.
- **Dead Letter Queue.** If the job still fails after 5 tries, it moves to the DLQ, the event is marked `failed`, and an alert goes out. The event is still saved in MongoDB, so once the problem is fixed, we can **replay** it.

## 3. Avoiding processing the same event twice

Shopify gives every webhook a unique id in the `X-Shopify-Webhook-Id` header. If Shopify resends an event, the id stays the same. We use that one id at each step:

1. **Receiver: unique index in MongoDB.** The `webhook_events` collection has a unique index on the webhook id. If the same event arrives again, the insert fails and we know it's a duplicate. We still reply `200` (otherwise Shopify keeps resending), but we don't save or queue it again. Nothing is lost, because the first copy is already stored.
2. **Queue: job id = webhook id.** BullMQ ignores a new job whose id already exists. So when the Recovery job re-adds an event that is actually still waiting in the queue, no second job is created.
3. **Worker: atomic claim.** The worker only works on an event it moved from `received` to `processing` itself (see section 2). Events already `processing` or `processed` are skipped. An event becomes `processed` only after success, and goes back to `received` on failure, so a failed attempt is retried, never skipped or lost.

The worker also sends the webhook id as an `Idempotency-Key` to the downstream service. If the worker crashes right after a successful call, the retry won't create the same thing twice there either.

## 4. Monitoring

These are the four things to watch, with an alert on each:

| What to watch | What it tells us |
|---|---|
| Receiver errors and slow replies | Shopify is getting failures and will keep resending |
| Queue size and the age of the oldest waiting job | The worker is falling behind or has stopped |
| Failed jobs per minute, and events re-queued by the Recovery job | A downstream service is down, or Redis is having problems |
| DLQ not empty | Some events need a person to look at them |

Every log line includes the webhook id, so one event can be followed from the receiver to the downstream call.

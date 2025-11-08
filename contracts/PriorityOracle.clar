;; PriorityOracle.clar

(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-ORACLE-NOT-REGISTERED u101)
(define-constant ERR-INVALID-PRIORITY u102)
(define-constant ERR-USER-ALREADY-VERIFIED u103)
(define-constant ERR-VERIFICATION-EXPIRED u104)
(define-constant ERR-INVALID-PROOF u105)
(define-constant ERR-PROOF-NOT-FOUND u106)

(define-constant PRIORITY-CRITICAL u4)
(define-constant PRIORITY-HIGH u3)
(define-constant PRIORITY-MEDIUM u2)
(define-constant PRIORITY-LOW u1)

(define-data-var oracle-admin principal tx-sender)
(define-data-var verification-fee uint u1000)
(define-data-var proof-expiry-blocks uint u10080)

(define-map registered-oracles principal bool)
(define-map user-verifications principal {
    priority: uint,
    verified-by: principal,
    timestamp: uint,
    proof-hash: (buff 32),
    expires-at: uint,
    active: bool
})
(define-map proof-index (buff 32) principal)

(define-read-only (is-oracle (oracle principal))
    (default-to false (map-get? registered-oracles oracle)))

(define-read-only (get-user-verification (user principal))
    (map-get? user-verifications user))

(define-read-only (get-proof-user (proof-hash (buff 32)))
    (map-get? proof-index proof-hash))

(define-private (validate-priority (priority uint))
    (if (or (is-eq priority PRIORITY-CRITICAL)
            (is-eq priority PRIORITY-HIGH)
            (is-eq priority PRIORITY-MEDIUM)
            (is-eq priority PRIORITY-LOW))
        (ok true)
        (err ERR-INVALID-PRIORITY)))

(define-public (register-oracle (oracle principal))
    (let ((caller tx-sender))
        (asserts! (is-eq caller (var-get oracle-admin)) (err ERR-NOT-AUTHORIZED))
        (map-set registered-oracles oracle true)
        (ok true)))

(define-public (deregister-oracle (oracle principal))
    (let ((caller tx-sender))
        (asserts! (is-eq caller (var-get oracle-admin)) (err ERR-NOT-AUTHORIZED))
        (map-delete registered-oracles oracle)
        (ok true)))

(define-public (set-verification-fee (new-fee uint))
    (begin
        (asserts! (is-eq tx-sender (var-get oracle-admin)) (err ERR-NOT-AUTHORIZED))
        (var-set verification-fee new-fee)
        (ok true)))

(define-public (set-proof-expiry (blocks uint))
    (begin
        (asserts! (is-eq tx-sender (var-get oracle-admin)) (err ERR-NOT-AUTHORIZED))
        (asserts! (> blocks u720) (err ERR-INVALID-PROOF))
        (var-set proof-expiry-blocks blocks)
        (ok true)))

(define-public (submit-verification (user principal) (priority uint) (proof-hash (buff 32)))
    (let ((caller tx-sender)
          (current (map-get? user-verifications user)))
        (asserts! (is-oracle caller) (err ERR-ORACLE-NOT-REGISTERED))
        (try! (validate-priority priority))
        (asserts! (is-none current) (err ERR-USER-ALREADY-VERIFIED))
        (let ((expires-at (+ block-height (var-get proof-expiry-blocks))))
            (map-set user-verifications user
                { priority: priority,
                  verified-by: caller,
                  timestamp: block-height,
                  proof-hash: proof-hash,
                  expires-at: expires-at,
                  active: true })
            (map-set proof-index proof-hash user)
            (print { event: "user-verified", user: user, priority: priority, proof: proof-hash })
            (ok true))))

(define-public (revoke-verification (user principal))
    (let ((caller tx-sender)
          (record (unwrap! (map-get? user-verifications user) (err ERR-PROOF-NOT-FOUND))))
        (asserts! (or (is-eq caller (get verified-by record))
                      (is-eq caller (var-get oracle-admin))) (err ERR-NOT-AUTHORIZED))
        (map-set user-verifications user
            (merge record { active: false }))
        (print { event: "verification-revoked", user: user })
        (ok true)))

(define-public (renew-verification (user principal) (new-proof-hash (buff 32)))
    (let ((record (unwrap! (map-get? user-verifications user) (err ERR-PROOF-NOT-FOUND)))
          (caller tx-sender))
        (asserts! (is-oracle caller) (err ERR-ORACLE-NOT-REGISTERED))
        (asserts! (< block-height (get expires-at record)) (err ERR-VERIFICATION-EXPIRED))
        (let ((new-expires (+ block-height (var-get proof-expiry-blocks))))
            (map-delete proof-index (get proof-hash record))
            (map-set user-verifications user
                (merge record
                    { proof-hash: new-proof-hash,
                      timestamp: block-height,
                      expires-at: new-expires }))
            (map-set proof-index new-proof-hash user)
            (ok true))))

(define-read-only (is-verification-active (user principal))
    (match (map-get? user-verifications user)
        v (and (get active v) (>= (get expires-at v) block-height))
        false))

(define-read-only (get-active-priority (user principal))
    (match (map-get? user-verifications user)
        v (if (and (get active v) (>= (get expires-at v) block-height))
              (some (get priority v))
              none)
        none))
(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-EMERGENCY-NOT-ACTIVE u101)
(define-constant ERR-INVALID-REQUEST u102)
(define-constant ERR-INSUFFICIENT-POWER u103)
(define-constant ERR-REQUEST-NOT-FOUND u104)
(define-constant ERR-ALREADY-ALLOCATED u105)
(define-constant ERR-INVALID-PRIORITY u106)
(define-constant ERR-REQUEST-EXPIRED u107)
(define-constant ERR-PROVIDER-NOT-REGISTERED u108)
(define-constant ERR-USER-NOT-REGISTERED u109)
(define-constant ERR-REALLOCATE-FAILED u110)

(define-private (get-pending-request-ids)
    (map uint-to-buff (list u0 u1 u2 u3 u4 u5 u6 u7 u8 u9)))

(define-private (get-request-range)
    (map uint-to-buff (list u0 u1 u2 u3 u4 u5 u6 u7 u8 u9)))

(define-constant PRIORITY-CRITICAL u4)
(define-constant PRIORITY-HIGH u3)
(define-constant PRIORITY-MEDIUM u2)
(define-constant PRIORITY-LOW u1)

(define-data-var emergency-active bool false)
(define-data-var next-request-id uint u0)
(define-data-var total-available-power uint u0)
(define-data-var allocation-cycle uint u0)

(define-map user-registry principal { priority: uint, location: (string-utf8 100), verified: bool })
(define-map provider-registry principal { capacity: uint, available: uint, active: bool })
(define-map power-requests uint {
    requester: principal,
    amount: uint,
    duration: uint,
    priority: uint,
    location: (string-utf8 100),
    timestamp: uint,
    status: (string-ascii 20),
    allocated-power: uint
})
(define-map allocations { request-id: uint, provider: principal } { amount: uint, start-cycle: uint })
(define-map cycle-allocations uint (list 200 uint))

(define-read-only (is-emergency-active)
    (var-get emergency-active))

(define-read-only (get-request (id uint))
    (map-get? power-requests id))

(define-read-only (get-user (user principal))
    (map-get? user-registry user))

(define-read-only (get-provider (provider principal))
    (map-get? provider-registry provider))

(define-read-only (get-allocation (request-id uint) (provider principal))
    (map-get? allocations { request-id: request-id, provider: provider }))

(define-private (validate-priority (priority uint))
    (match priority
        p (if (or (is-eq p PRIORITY-CRITICAL)
                  (is-eq p PRIORITY-HIGH)
                  (is-eq p PRIORITY-MEDIUM)
                  (is-eq p PRIORITY-LOW))
              (ok true)
              (err ERR-INVALID-PRIORITY))
        (err ERR-INVALID-PRIORITY)))

(define-private (validate-request-params (amount uint) (duration uint) (location (string-utf8 100)))
    (if (and (> amount u0) (> duration u0) (<= duration u720) (> (len location) u0) (<= (len location) u100))
        (ok true)
        (err ERR-INVALID-REQUEST)))

(define-private (get-user-priority (user principal))
    (match (map-get? user-registry user)
        entry (get priority entry)
        u0))

(define-private (sort-requests-by-priority (a { id: uint, priority: uint, timestamp: uint })
                                          (b { id: uint, priority: uint, timestamp: uint }))
    (if (> (get priority a) (get priority b))
        a
        (define-private (get-pending-request-ids)
            (list u0 u1 u2 u3 u4 u5 u6 u7 u8 u9))

        (define-private (get-request-range)
            (list u0 u1 u2 u3 u4 u5 u6 u7 u8 u9))

        (define-constant PRIORITY-CRITICAL u4)
            (if (<= (get timestamp a) (get timestamp b)) a b)))

(define-public (register-user (priority uint) (location (string-utf8 100)))
    (let ((caller tx-sender))
        (try! (validate-priority priority))
        (asserts! (> (len location) u0) (err ERR-INVALID-REQUEST))
        (map-set user-registry caller
            { priority: priority, location: location, verified: true })
        (ok true)))

(define-public (register-provider (capacity uint))
    (let ((caller tx-sender))
        (asserts! (> capacity u0) (err ERR-INVALID-REQUEST))
        (map-set provider-registry caller
            { capacity: capacity, available: capacity, active: true })
        (var-set total-available-power (+ (var-get total-available-power) capacity))
        (ok true)))

(define-public (update-provider-capacity (new-capacity uint))
    (let ((caller tx-sender)
          (current (unwrap! (map-get? provider-registry caller) (err ERR-PROVIDER-NOT-REGISTERED)))
          (diff (if (> new-capacity (get capacity current))
                    (- new-capacity (get capacity current))
                    (- (get capacity current) new-capacity))))
        (asserts! (> new-capacity u0) (err ERR-INVALID-REQUEST))
        (map-set provider-registry caller
            (merge current { capacity: new-capacity, available: new-capacity }))
        (var-set total-available-power (+ (var-get total-available-power) (if (> new-capacity (get capacity current)) diff (- diff))))
        (ok true)))

(define-public (submit-request (amount uint) (duration uint) (location (string-utf8 100)))
    (let ((requester tx-sender)
          (request-id (var-get next-request-id))
          (user-data (unwrap! (map-get? user-registry requester) (err ERR-USER-NOT-REGISTERED)))
          (priority (get priority user-data)))
        (try! (validate-request-params amount duration location))
        (asserts! (var-get emergency-active) (err ERR-EMERGENCY-NOT-ACTIVE))
        (map-set power-requests request-id
            { requester: requester,
              amount: amount,
              duration: duration,
              priority: priority,
              location: location,
              timestamp: block-height,
              status: "pending",
              allocated-power: u0 })
        (var-set next-request-id (+ request-id u1))
        (print { event: "request-submitted", id: request-id, requester: requester })
        (ok request-id)))

(define-public (activate-emergency)
    (begin
        (asserts! (not (var-get emergency-active)) (err ERR-ALREADY-ALLOCATED))
        (var-set emergency-active true)
        (var-set allocation-cycle (+ (var-get allocation-cycle) u1))
        (ok true)))

(define-public (deactivate-emergency)
    (begin
        (asserts! (var-get emergency-active) (err ERR-EMERGENCY-NOT-ACTIVE))
        (var-set emergency-active false)
        (ok true)))

(define-private (match-request-to-provider (request-id uint) (provider principal) (amount uint))
    (let ((prov (unwrap! (map-get? provider-registry provider) (err ERR-PROVIDER-NOT-REGISTERED)))
          (current-avail (get available prov)))
        (if (>= current-avail amount)
            (begin
                (map-set provider-registry provider
                    (merge prov { available: (- current-avail amount) }))
                (map-set allocations { request-id: request-id, provider: provider }
                    { amount: amount, start-cycle: (var-get allocation-cycle) })
                (ok amount))
            (err ERR-INSUFFICIENT-POWER))))

(define-public (allocate-power (request-id uint))
    (let ((request (unwrap! (map-get? power-requests request-id) (err ERR-REQUEST-NOT-FOUND)))
          (status (get status request)))
        (asserts! (var-get emergency-active) (err ERR-EMERGENCY-NOT-ACTIVE))
        (asserts! (is-eq status "pending") (err ERR-ALREADY-ALLOCATED))
        (asserts! (<= (+ (get timestamp request) (get duration request)) (+ block-height u10)) (err ERR-REQUEST-EXPIRED))
        (let ((providers (filter (lambda (p) (> (get available (unwrap-panic (map-get? provider-registry p))) u0))
                                (map (lambda (x) (unwrap-panic x)) (list tx-sender 'SP000000000000000000002Q6VF78)))))
            (let ((allocated (try! (fold match-request-to-provider
                  providers
                  (get amount request)))))
                (map-set power-requests request-id
                    (merge request { status: "allocated", allocated-power: allocated }))
                (var-set total-available-power (- (var-get total-available-power) allocated))
                (print { event: "power-allocated", request-id: request-id, amount: allocated })
                (ok allocated)))))

(define-public (reallocate-power (request-id uint))
    (let ((request (unwrap! (map-get? power-requests request-id) (err ERR-REQUEST-NOT-FOUND)))
          (current-status (get status request)))
        (asserts! (var-get emergency-active) (err ERR-EMERGENCY-NOT-ACTIVE))
        (asserts! (or (is-eq current-status "allocated") (is-eq current-status "partial")) (err ERR-INVALID-REQUEST))
        (let ((pending-requests (filter (lambda (r) (is-eq (get status (unwrap-panic (map-get? power-requests r))) "pending"))
                                       (get-pending-request-ids)))
              (high-priority (filter (lambda (r) (>= (get priority (unwrap-panic (map-get? power-requests r))) PRIORITY_HIGH))
                                    pending-requests)))
            (if (> (len high-priority) u0)
                (let ((top (fold sort-requests-by-priority high-priority (car high-priority))))
                    (try! (release-allocation request-id))
                    (try! (allocate-power (get id top)))
                    (ok true))
                (err ERR-REALLOCATE-FAILED)))))

(define-private (release-allocation (request-id uint))
    (let ((request (unwrap! (map-get? power-requests request-id) (err ERR-REQUEST-NOT-FOUND)))
          (allocs (map (lambda (p) (map-get? allocations { request-id: request-id, provider: p })) (list tx-sender))))
        (fold (lambda (acc alloc)
                (match alloc
                    a (begin
                        (let ((prov (unwrap-panic (map-get? provider-registry (get provider a)))))
                            (map-set provider-registry (get provider a)
                                (merge prov { available: (+ (get available prov) (get amount a)) }))
                            (var-set total-available-power (+ (var-get total-available-power) (get amount a)))
                            (map-delete allocations { request-id: request-id, provider: (get provider a) })
                            (ok true)))
                    acc))
              allocs
              (ok true))
        (map-set power-requests request-id
            (merge request { status: "released", allocated-power: u0 }))
        (ok true)))

(define-public (get-pending-requests)
    (ok (filter (lambda (id) (is-eq (get status (unwrap-panic (map-get? power-requests id))) "pending"))
                (get-request-range)))

(define-public (get-total-available-power)
    (ok (var-get total-available-power))

(define-public (get-allocation-summary (request-id uint))
    (let ((request (unwrap! (map-get? power-requests request-id) (err ERR-REQUEST-NOT-FOUND))))
        (ok { requester: (get requester request),
              requested: (get amount request),
              allocated: (get allocated-power request),
              status: (get status request) })))))
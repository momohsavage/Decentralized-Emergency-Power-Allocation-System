;; EmergencyDeclaration.clar

(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-EMERGENCY-ALREADY-ACTIVE u101)
(define-constant ERR-EMERGENCY-NOT-ACTIVE u102)
(define-constant ERR-INVALID-LOCATION u103)
(define-constant ERR-INVALID-DURATION u104)
(define-constant ERR-ORACLE-NOT-SET u105)
(define-constant ERR-INVALID-DISASTER-TYPE u106)
(define-constant ERR-DECLARATION-EXPIRED u107)
(define-constant ERR-INSUFFICIENT-VOTES u108)

(define-constant DISASTER-HURRICANE u1)
(define-constant DISASTER-EARTHQUAKE u2)
(define-constant DISASTER-FLOOD u3)
(define-constant DISASTER-WILDFIRE u4)
(define-constant DISASTER-BLACKOUT u5)

(define-data-var emergency-active bool false)
(define-data-var current-declaration-id uint u0)
(define-data-var oracle-contract (optional principal) none)
(define-data-var governance-quorum uint u3)
(define-data-var min-votes-required uint u2)

(define-map declarations uint {
    disaster-type: uint,
    location: (string-utf8 100),
    severity: uint,
    duration-blocks: uint,
    timestamp: uint,
    declared-by: principal,
    status: (string-ascii 20),
    vote-count: uint
})

(define-map voter-records { declaration-id: uint, voter: principal } bool)

(define-read-only (is-emergency-active)
    (var-get emergency-active))

(define-read-only (get-current-declaration)
    (map-get? declarations (var-get current-declaration-id)))

(define-read-only (get-declaration (id uint))
    (map-get? declarations id))

(define-read-only (has-voted (declaration-id uint) (voter principal))
    (default-to false (map-get? voter-records { declaration-id: declaration-id, voter: voter })))

(define-private (validate-disaster-type (dtype uint))
    (if (or (is-eq dtype DISASTER-HURRICANE)
            (is-eq dtype DISASTER-EARTHQUAKE)
            (is-eq dtype DISASTER-FLOOD)
            (is-eq dtype DISASTER-WILDFIRE)
            (is-eq dtype DISASTER-BLACKOUT))
        (ok true)
        (err ERR-INVALID-DISASTER-TYPE)))

(define-private (validate-location (loc (string-utf8 100)))
    (if (and (> (len loc) u0) (<= (len loc) u100))
        (ok true)
        (err ERR-INVALID-LOCATION)))

(define-private (validate-duration (dur uint))
    (if (and (>= dur u24) (<= dur u10080))
        (ok true)
        (err ERR-INVALID-DURATION)))

(define-private (validate-severity (sev uint))
    (if (and (>= sev u1) (<= sev u5))
        (ok true)
        (err ERR-INVALID-REQUEST)))

(define-public (set-oracle (oracle principal))
    (let ((current (var-get oracle-contract)))
        (asserts! (is-none current) (err ERR-NOT-AUTHORIZED))
        (var-set oracle-contract (some oracle))
        (ok true)))

(define-public (propose-declaration (disaster-type uint) (location (string-utf8 100)) (severity uint) (duration-blocks uint))
    (let ((declaration-id (+ (var-get current-declaration-id) u1))
          (caller tx-sender))
        (try! (validate-disaster-type disaster-type))
        (try! (validate-location location))
        (try! (validate-severity severity))
        (try! (validate-duration duration-blocks))
        (asserts! (not (var-get emergency-active)) (err ERR-EMERGENCY-ALREADY-ACTIVE))
        (map-set declarations declaration-id
            { disaster-type: disaster-type,
              location: location,
              severity: severity,
              duration-blocks: duration-blocks,
              timestamp: block-height,
              declared-by: caller,
              status: "proposed",
              vote-count: u1 })
        (map-set voter-records { declaration-id: declaration-id, voter: caller } true)
        (var-set current-declaration-id declaration-id)
        (print { event: "declaration-proposed", id: declaration-id })
        (ok declaration-id)))

(define-public (vote-on-declaration (declaration-id uint))
    (let ((declaration (unwrap! (map-get? declarations declaration-id) (err ERR-REQUEST-NOT-FOUND)))
          (caller tx-sender))
        (asserts! (is-eq (get status declaration) "proposed") (err ERR-INVALID-STATUS))
        (asserts! (not (has-voted declaration-id caller)) (err ERR-ALREADY-ALLOCATED))
        (let ((new-vote-count (+ (get vote-count declaration) u1)))
            (map-set voter-records { declaration-id: declaration-id, voter: caller } true)
            (map-set declarations declaration-id
                (merge declaration { vote-count: new-vote-count }))
            (if (>= new-vote-count (var-get min-votes-required))
                (begin
                    (var-set emergency-active true)
                    (map-set declarations declaration-id
                        (merge declaration { status: "active", vote-count: new-vote-count }))
                    (print { event: "emergency-activated", declaration-id: declaration-id })
                    (ok true))
                (ok false)))))

(define-public (end-emergency)
    (let ((current-id (var-get current-declaration-id))
          (declaration (unwrap! (map-get? declarations current-id) (err ERR-REQUEST-NOT-FOUND))))
        (asserts! (var-get emergency-active) (err ERR-EMERGENCY-NOT-ACTIVE))
        (asserts! (>= block-height (+ (get timestamp declaration) (get duration-blocks declaration))) (err ERR-DECLARATION-EXPIRED))
        (var-set emergency-active false)
        (map-set declarations current-id
            (merge declaration { status: "ended" }))
        (print { event: "emergency-ended", declaration-id: current-id })
        (ok true)))

(define-public (get-active-status)
    (ok { active: (var-get emergency-active),
          current-id: (var-get current-declaration-id) }))

(define-public (get-vote-progress (declaration-id uint))
    (match (map-get? declarations declaration-id)
        decl (ok { votes: (get vote-count decl),
                   required: (var-get min-votes-required),
                   status: (get status decl) })
        (err ERR-REQUEST-NOT-FOUND)))
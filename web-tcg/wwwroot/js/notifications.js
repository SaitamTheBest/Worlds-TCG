document.addEventListener("DOMContentLoaded", () => {
    const root = document.getElementById("tcgNotification");

    if (!root)
        return;

    const trigger = document.getElementById("tcgNotificationTrigger");
    const popup = document.getElementById("tcgNotificationPopup");
    const badge = document.getElementById("tcgNotificationBadge");
    const list = document.getElementById("tcgNotificationList");
    const readAllButton = document.getElementById("tcgNotificationReadAll");
    const headerCount = document.getElementById("tcgNotificationHeaderCount");
    const toastContainer = document.getElementById("tcgNotificationToastContainer");

    let unreadCount =
        Number(root.dataset.unreadCount || 0);

    function getAntiForgeryToken() {
        return root
            .querySelector('input[name="__RequestVerificationToken"]')
            ?.value || "";
    }

    const error = document.getElementById("tcgNotificationError");
    const filters = root.querySelectorAll("[data-filter]");
    const motion = () => window.gsap && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isOpen = () => root.classList.contains("is-open");

    function setError(message) {
        error.textContent = message;
        error.hidden = !message;
    }

    function setPopupOpen(open) {
        if (open === isOpen())
            return;

        root.classList.toggle("is-open", open);
        trigger.setAttribute("aria-expanded", open ? "true" : "false");

        if (!open) {
            setError("");
            return;
        }

        refreshDates();

        if (motion()) {
            window.gsap.fromTo(popup, { clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0% 0)", duration: .32, ease: "power3.out", clearProps: "clipPath" });
            window.gsap.from(list.querySelectorAll(".tcg-notification-item"), { x: 16, opacity: 0, duration: .26, stagger: .03, delay: .05, ease: "power2.out", clearProps: "all" });
        }
    }

    function updateUnreadCount(value) {
        unreadCount = Math.max(0, value);

        root.dataset.unreadCount =
            unreadCount.toString();

        if (unreadCount <= 0) {
            badge.classList.add("hidden");
            badge.textContent = "";
            readAllButton.disabled = true;
        }
        else {
            badge.classList.remove("hidden");
            badge.textContent =
                unreadCount > 99
                    ? "99+"
                    : unreadCount.toString();

            readAllButton.disabled = false;
        }

        headerCount.textContent =
            `${unreadCount} non lue${unreadCount > 1 ? "s" : ""}`;

        trigger.setAttribute("aria-label", `Notifications, ${headerCount.textContent}`);
    }

    function formatDate(value) {
        const date = new Date(value);

        if (Number.isNaN(date.getTime()))
            return "";

        const time = date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);

        if (new Date().toDateString() === date.toDateString())
            return `aujourd’hui à ${time}`;

        if (yesterday.toDateString() === date.toDateString())
            return `hier à ${time}`;

        return `le ${date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} à ${time}`;
    }

    function refreshDates() {
        document
            .querySelectorAll("[data-notification-date]")
            .forEach(element => {
                element.textContent =
                    formatDate(
                        element.dataset.notificationDate
                    );
            });
    }

    const KINDS = {
        success: ["circle-check", "Réussite"],
        warning: ["triangle-alert", "Attention"],
        error: ["circle-alert", "Erreur"],
        info: ["info", "Information"]
    };

    function kindOf(type) {
        const key = String(type || "").toLowerCase();
        return KINDS[key] ? key : "info";
    }

    function getIcon(type) {
        return KINDS[kindOf(type)][0];
    }

    function createNotificationElement(notification) {
        const button =
            document.createElement("button");

        button.type = "button";

        button.className =
            "tcg-notification-item is-unread";

        button.dataset.type =
            kindOf(notification.type);

        button.dataset.notificationId =
            notification.id;

        button.dataset.notificationUrl =
            notification.actionUrl || "";

        const icon =
            document.createElement("span");

        icon.className =
            "tcg-notification-item-icon";

        icon.innerHTML =
            `<i data-lucide="${getIcon(notification.type)}"></i>`;

        const content =
            document.createElement("span");

        content.className =
            "tcg-notification-item-content";

        const title =
            document.createElement("strong");

        title.textContent =
            notification.title;

        const message =
            document.createElement("span");

        message.textContent =
            notification.message;

        const time =
            document.createElement("time");

        time.dataset.notificationDate =
            notification.createdAt;

        time.textContent =
            formatDate(notification.createdAt);

        const meta =
            document.createElement("small");

        meta.append(
            `${KINDS[kindOf(notification.type)][1]} · `,
            time
        );

        content.append(
            title,
            message,
            meta
        );

        const unreadDot =
            document.createElement("span");

        unreadDot.className =
            "tcg-notification-unread-dot";

        unreadDot.innerHTML =
            '<span class="sr-only">Non lue</span>';

        button.append(
            icon,
            content,
            unreadDot
        );

        return button;
    }

    function addNotification(notification) {
        const element =
            createNotificationElement(
                notification
            );

        list.prepend(element);

        while (
            list.querySelectorAll(
                ".tcg-notification-item"
            ).length > 10
        ) {
            [...list.querySelectorAll(".tcg-notification-item")].at(-1).remove();
        }

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        if (motion()) {
            if (isOpen())
                window.gsap.from(element, { x: 24, opacity: 0, duration: .35, ease: "power3.out", clearProps: "all" });
            else
                window.gsap.fromTo(trigger.firstElementChild, { rotate: -16 }, { rotate: 0, duration: .8, ease: "elastic.out(1, .3)", transformOrigin: "50% 10%", clearProps: "all" });
        }
    }

    async function markAsRead(element) {
        if (!element.classList.contains("is-unread"))
            return;

        const id =
            element.dataset.notificationId;

        const response =
            await fetch(
                `/api/notifications/${id}/read`,
                {
                    method: "POST",
                    headers: {
                        "RequestVerificationToken":
                            getAntiForgeryToken()
                    }
                }
            );

        if (!response.ok) {
            setError("Impossible de marquer la notification comme lue. Réessayez.");
            return;
        }

        element.classList.remove("is-unread");
        element.classList.add("is-read");

        element
            .querySelector(
                ".tcg-notification-unread-dot"
            )
            ?.remove();

        updateUnreadCount(
            unreadCount - 1
        );
    }

    function showToast(notification) {
        if (!toastContainer)
            return;

        const toast =
            document.createElement("div");

        toast.className =
            "tcg-notification-toast";

        const icon =
            document.createElement("span");

        icon.className =
            "tcg-notification-toast-icon";

        icon.innerHTML =
            `<i data-lucide="${getIcon(notification.type)}"></i>`;

        const content =
            document.createElement("span");

        content.className =
            "tcg-notification-toast-content";

        const title =
            document.createElement("strong");

        title.textContent =
            notification.title;

        const message =
            document.createElement("span");

        message.textContent =
            notification.message;

        content.append(
            title,
            message
        );

        toast.append(
            icon,
            content
        );

        toastContainer.prepend(toast);

        if (typeof lucide !== "undefined")
            lucide.createIcons();

        requestAnimationFrame(() => {
            toast.classList.add(
                "is-visible"
            );
        });

        setTimeout(() => {
            toast.classList.remove(
                "is-visible"
            );

            setTimeout(
                () => toast.remove(),
                250
            );
        }, 4500);
    }

    trigger.addEventListener("click", () => setPopupOpen(!isOpen()));

    document.addEventListener("click", event => {
        if (!root.contains(event.target))
            setPopupOpen(false);
    });

    root.addEventListener("focusout", event => {
        if (event.relatedTarget && !root.contains(event.relatedTarget))
            setPopupOpen(false);
    });

    document.addEventListener("keydown", event => {
        if (event.key !== "Escape" || !isOpen())
            return;

        setPopupOpen(false);
        trigger.focus();
    });

    filters.forEach(button => button.addEventListener("click", () => {
        filters.forEach(other => other.setAttribute("aria-pressed", String(other === button)));
        list.dataset.filter = button.dataset.filter;
    }));

    list.addEventListener(
        "click",
        async event => {
            const item =
                event.target.closest(
                    ".tcg-notification-item"
                );

            if (!item)
                return;

            try {
                await markAsRead(item);
            }
            catch (failure) {
                console.error(
                    "Impossible de lire la notification.",
                    failure
                );
                setError("Impossible de marquer la notification comme lue. Vérifiez votre connexion.");
            }

            const url =
                item.dataset.notificationUrl;

            if (url)
                window.location.href = url;
        }
    );

    readAllButton.addEventListener("click", async () => {
        if (unreadCount <= 0)
            return;

        setError("");
        readAllButton.disabled = true;
        readAllButton.textContent = "Lecture…";

        try {
            const response = await fetch("/api/notifications/read-all", {
                method: "POST",
                headers: { "RequestVerificationToken": getAntiForgeryToken() }
            });

            if (!response.ok)
                throw new Error(`HTTP ${response.status}`);

            list.querySelectorAll(".tcg-notification-item").forEach(item => {
                item.classList.remove("is-unread");
                item.classList.add("is-read");
                item.querySelector(".tcg-notification-unread-dot")?.remove();
            });

            updateUnreadCount(0);
        }
        catch (failure) {
            console.error("Impossible de marquer les notifications comme lues.", failure);
            setError("Impossible de tout marquer comme lu. Réessayez.");
            readAllButton.disabled = false;
        }
        finally {
            readAllButton.textContent = "Tout lire";
        }
    });

    refreshDates();

    if (
        typeof signalR !== "undefined"
    ) {
        const connection =
            new signalR.HubConnectionBuilder()
                .withUrl(
                    "/hubs/notifications"
                )
                .withAutomaticReconnect()
                .build();

        connection.on(
            "NotificationCreated",
            notification => {
                addNotification(
                    notification
                );

                updateUnreadCount(
                    unreadCount + 1
                );

                showToast(
                    notification
                );
            }
        );

        async function startConnection() {
            try {
                await connection.start();
            }
            catch (error) {
                console.error(
                    "Connexion SignalR notifications impossible.",
                    error
                );

                setTimeout(
                    startConnection,
                    5000
                );
            }
        }

        startConnection();
    }
});
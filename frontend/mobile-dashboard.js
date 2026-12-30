(() => {
    const world = document.getElementById('newWorld');
    const hub = document.getElementById('worldHub');

    if (!world || !hub ||
        !document.body.classList.contains('mobile-cinematic')) return;

    const stops = [...hub.querySelectorAll('.private-stop')];
    const nav = [...hub.querySelectorAll('.private-nav button')];
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');

    if (!stops.length) return;

    world.classList.add('winter-expedition');

    const destinations = [
        ['arrival', '01', 'The Winter Lodge'],
        ['mission', '02', 'Mission Control'],
        ['workshop', '03', 'Domain Lab'],
        ['knowledge', '04', 'Knowledge Vault'],
        ['evaluation', '05', 'Evaluation Arena']
    ];

    const sculptures = [
        null, 'compass', 'workshop', 'book', 'trophy'
    ];

    const scenes = [];

    stops.forEach((stop, i) => {
        const destination = destinations[i];
        if (!destination) return;

        stop.classList.add('expedition-stop');
        stop.dataset.destination = destination[0];

        const visual = document.createElement('div');
        visual.className = 'expedition-visual';
        visual.setAttribute('aria-hidden', 'true');

        const landscape = document.createElement('div');
        landscape.className = 'expedition-landscape';

        const atmosphere = document.createElement('div');
        atmosphere.className = 'expedition-atmosphere';

        const halo = document.createElement('div');
        halo.className = 'expedition-halo';

        const platform = document.createElement('div');
        platform.className = 'expedition-platform';

        const depth = document.createElement('div');
        depth.className = 'expedition-depth';

        visual.append(landscape, atmosphere, halo);

        if (sculptures[i]) {
            const image = document.createElement('img');

            image.className = 'expedition-sculpture';
            image.src =
                `/ui/assets/mobile/sculpture-${sculptures[i]}.webp`;

            image.alt = '';
            image.decoding = 'async';
            image.loading = 'lazy';

            depth.append(image);
            visual.append(platform, depth);
        }

        const snow = document.createElement('div');
        snow.className = 'expedition-snow';

        for (let j = 0; j < 14; j++) {
            const flake = document.createElement('i');

            flake.style.setProperty('--x',
                `${(j * 37 + i * 13) % 100}%`);

            flake.style.setProperty('--y',
                `${(j * 23) % 100}%`);

            flake.style.setProperty('--delay',
                `${-(j % 8)}s`);

            flake.style.setProperty('--duration',
                `${5 + j % 6}s`);

            snow.append(flake);
        }

        visual.append(snow);

        const label = document.createElement('div');
        label.className = 'expedition-scene-label';
        label.textContent =
            `${destination[1]} / ${destination[2]}`;

        visual.append(label);
        stop.prepend(visual);

        scenes.push({stop, visual, depth, landscape});
    });

    // Preserve the real participant checkpoint data.

    const mission = stops[1]?.querySelector('.private-copy');
    const progress = document.createElement('section');

    progress.className = 'expedition-progress';
    mission?.append(progress);

    function updateProgress() {
        const weeks = Array.isArray(window.wocCheckpointVisual)
            ? window.wocCheckpointVisual : [];

        const completed = weeks.filter(
            w => w.completed === true
        ).length;

        const total = weeks.length;
        const percentage = total
            ? Math.round(completed / total * 100) : 0;

        const checkpointMessage = document.getElementById('trailCount')?.textContent;
        const awaitingPublication = !total && checkpointMessage === 'Winter of Code starts on 1 January 2027. Checkpoints will be published soon.';

        const key = JSON.stringify([
            awaitingPublication,
            weeks.map(w => [w.id, w.completed])
        ]);

        if (progress.dataset.key === key) return;
        progress.dataset.key = key;

        progress.replaceChildren();

        const label = document.createElement('p');
        label.className = 'expedition-progress-label';
        label.textContent = 'YOUR EXPEDITION';

        const title = document.createElement('h3');
        title.textContent = total
            ? `${percentage}% completed`
            : 'Your journey awaits';

        const rail = document.createElement('div');
        rail.className = 'expedition-progress-rail';
        rail.setAttribute('role', 'progressbar');
        rail.setAttribute('aria-label', 'Checkpoint completion');
        rail.setAttribute('aria-valuemin', '0');
        rail.setAttribute('aria-valuemax', '100');
        rail.setAttribute('aria-valuenow', String(percentage));

        const fill = document.createElement('span');
        fill.style.width = `${percentage}%`;
        rail.append(fill);

        const note = document.createElement('p');
        note.textContent = total
            ? window.wocMLPathwayId
                ? `${completed} of ${total} checkpoints completed`
                : `${completed} of ${total} published checkpoints`
            : awaitingPublication
                ? checkpointMessage
                : 'Your lanterns will light as checkpoints are published and completed.';

        progress.append(label, title, rail, note);

        const ornaments = document.createElement('div');
        ornaments.className = 'expedition-ornaments';

        weeks.forEach((week, index) => {
            const ornament = document.createElement('span');

            ornament.className =
                week.completed === true ? 'lit' : '';

            ornament.textContent =
                week.completed === true ? '✓' : index + 1;

            ornament.setAttribute('aria-label',
                `Checkpoint ${index + 1}: ${
                    week.completed === true
                        ? 'completed' : 'incomplete'
                }`
            );

            ornaments.append(ornament);
        });

        progress.append(ornaments);
    }

    window.addEventListener('woc-progress', updateProgress);

    // Continuous scrolling, never independent screens.

    function headerHeight() {
        return hub.querySelector('.lodge-header')
            ?.getBoundingClientRect().height || 65;
    }

    function navigate(index) {
        const stop = stops[index];
        if (!stop) return;

        const top = world.scrollTop
            + stop.getBoundingClientRect().top
            - world.getBoundingClientRect().top
            - headerHeight();

        world.scrollTo({
            top: Math.max(0, top),
            behavior: reduced.matches ? 'instant' : 'smooth'
        });
    }

    hub.addEventListener('click', event => {
        const button = event.target.closest(
            '.private-nav button, [data-stop]'
        );

        if (!button) return;

        const index = button.hasAttribute('data-stop')
            ? Number(button.dataset.stop)
            : nav.indexOf(button);

        if (!Number.isInteger(index) ||
            index < 0 || index >= stops.length) return;

        event.preventDefault();
        event.stopImmediatePropagation();

        navigate(index);
    }, true);

    // Lightweight scroll-driven cinematic perspective.

    let pending = false;

    function render() {
        pending = false;

        if (world.hidden || hub.hidden) return;

        const viewport = world.getBoundingClientRect();
        const anchor = viewport.top + headerHeight() + 40;

        let active = 0;

        scenes.forEach(({stop, visual, depth, landscape}, i) => {
            const rect = stop.getBoundingClientRect();

            if (rect.top <= anchor) active = i;

            if (rect.bottom < viewport.top ||
                rect.top > viewport.bottom) {
                visual.classList.remove('in-view');
                return;
            }

            visual.classList.add('in-view');

            const distance = visual.getBoundingClientRect().top
                - viewport.top - headerHeight();

            const p = Math.max(-1, Math.min(1,
                distance / world.clientHeight));

            if (!reduced.matches) {
                landscape.style.transform =
                    `translate3d(0,${p * -22}px,0) scale(1.09)`;

                depth.style.transform =
                    `translate3d(0,${p * -35}px,0) rotateY(${p * 9}deg)`;
            }
        });

        if (world.scrollHeight - world.scrollTop -
            world.clientHeight < 8) {
            active = stops.length - 1;
        }

        nav.forEach((button, index) => {
            button.classList.toggle(
                'expedition-active', index === active
            );
        });
    }

    function schedule() {
        if (pending) return;
        pending = true;
        requestAnimationFrame(render);
    }

    world.addEventListener('scroll', schedule, {passive:true});
    window.addEventListener('resize', schedule, {passive:true});

    new MutationObserver(() => {
        updateProgress();
        schedule();
    }).observe(world, {
        attributes:true,
        attributeFilter:['hidden','class']
    });

    updateProgress();
    schedule();
})();

/* WINTER EXPEDITION — MOTION PARALLAX */

(() => {
    const world = document.getElementById('newWorld');
    const hub = document.getElementById('worldHub');

    if (!world || !hub ||
        !world.classList.contains('winter-expedition')) return;

    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const scenes = [...hub.querySelectorAll('.expedition-visual')];

    let enabled = false;
    let baseline = null;
    let targetX = 0, targetY = 0;
    let x = 0, y = 0;
    let raf = 0;

    const clamp = (v, min, max) =>
        Math.max(min, Math.min(max, v));

    function active() {
        return enabled &&
            !document.hidden &&
            !world.hidden &&
            !hub.hidden &&
            !reduced.matches;
    }

    function render() {
        raf = 0;

        if (!active()) return;

        // Smooth sensor movement to avoid jitter.
        x += (targetX - x) * 0.12;
        y += (targetY - y) * 0.12;

        scenes.forEach(scene => {
            if (!scene.classList.contains('in-view')) return;

            scene.style.setProperty('--tilt-x', x.toFixed(3));
            scene.style.setProperty('--tilt-y', y.toFixed(3));
        });

        if (Math.abs(targetX - x) > .005 ||
            Math.abs(targetY - y) > .005) {
            raf = requestAnimationFrame(render);
        }
    }

    function orientation(event) {
        if (!active()) return;

        if (!Number.isFinite(event.gamma) ||
            !Number.isFinite(event.beta)) return;

        // Calibrate to the user's natural holding position.
        if (!baseline) {
            baseline = {
                gamma: event.gamma,
                beta: event.beta
            };
        }

        targetX = clamp(
            (event.gamma - baseline.gamma) / 25,
            -1, 1
        );

        const pitch = (
            (event.beta - baseline.beta + 540) % 360
        ) - 180;

        targetY = clamp(pitch / 25, -1, 1);

        if (!raf) raf = requestAnimationFrame(render);
    }

    function reset() {
        baseline = null;
        targetX = targetY = x = y = 0;

        scenes.forEach(scene => {
            scene.style.setProperty('--tilt-x', '0');
            scene.style.setProperty('--tilt-y', '0');
        });

        cancelAnimationFrame(raf);
        raf = 0;
    }

    function disable() {
        enabled = false;

        window.removeEventListener(
            'deviceorientation', orientation
        );

        reset();
    }

    function activate() {
        if (enabled || reduced.matches ||
            !window.DeviceOrientationEvent ||
            !window.isSecureContext) return;

        reset();
        enabled = true;

        window.addEventListener(
            'deviceorientation',
            orientation,
            {passive:true}
        );
    }

    if (window.DeviceOrientationEvent &&
        window.isSecureContext) {

        if (typeof DeviceOrientationEvent.requestPermission
            === 'function') {

            async function requestMotion(event) {
                if (!event.isTrusted || world.hidden ||
                    hub.hidden || reduced.matches) return;

                if (!event.target.closest(
                    '.private-nav button, [data-stop]'
                )) return;

                hub.removeEventListener(
                    'click', requestMotion, true
                );

                try {
                    const permission =
                        await DeviceOrientationEvent.requestPermission();

                    if (permission === 'granted') {
                        activate();
                    }
                } catch {
                    // Continue with normal cinematic animations.
                }
            }

            hub.addEventListener(
                'click', requestMotion, true
            );

        } else {
            activate();
        }
    }

    document.addEventListener('visibilitychange', reset);
    window.addEventListener('orientationchange', reset);
    reduced.addEventListener('change', disable);

    new MutationObserver(() => {
        if (world.hidden || hub.hidden) reset();
    }).observe(world, {
        attributes:true,
        attributeFilter:['hidden','class']
    });


})();

/* DOMAIN LAB — ASSIGNED TRACK SCULPTURE */

(() => {
    const world = document.getElementById('newWorld');
    const allocation = document.getElementById('worldAllocation');

    const sculpture = document.querySelector(
        '[data-destination="workshop"] .expedition-sculpture'
    );

    if (!world || !allocation || !sculpture) return;

    function updateTrackSculpture() {
        const text = allocation.textContent.toLowerCase();

        let asset = 'sculpture-workshop.webp';

        if (text.includes('python')) {
            asset = 'sculpture-python.webp';
        } else if (
            /ai\s*\/\s*ml/.test(text) ||
            text.includes('machine learning')
        ) {
            asset = 'sculpture-aiml.webp';
        } else if (text.includes('backend')) {
            asset = 'sculpture-backend.webp';
        } else if (text.includes('system design')) {
            asset = 'sculpture-system-design.webp';
        }

        const url = `/ui/assets/mobile/${asset}`;

        if (sculpture.dataset.trackAsset === asset) return;

        const image = new Image();

        image.onload = () => {
            if (sculpture.dataset.requestedAsset !== asset) return;

            sculpture.src = url;
            sculpture.dataset.trackAsset = asset;
        };

        sculpture.dataset.requestedAsset = asset;
        image.src = url;
    }

    new MutationObserver(updateTrackSculpture).observe(
        allocation, {
            childList: true,
            subtree: true,
            characterData: true
        }
    );

    new MutationObserver(updateTrackSculpture).observe(
        world, {
            attributes: true,
            attributeFilter: ['hidden']
        }
    );

    updateTrackSculpture();
})();

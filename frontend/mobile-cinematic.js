(() => {
    const chapters = [...document.querySelectorAll('main .chapter')];
    if (!chapters.length) return;

    // Mobile cinematic world does not have a continuous Santa guide.
    const mobileCopy = [
        [/Santa is waiting\. Your winter journey begins here\./gi,
         'Your winter expedition begins here.'],

        [/Follow Santa into the world of MSTC\./gi,
         'Step into the immersive world of MSTC.'],

        [/Scroll to follow Santa/gi,
         'Scroll to explore'],

        [/Follow Santa/gi,
         'Continue your expedition']
    ];

    chapters.forEach(chapter => {
        const walker = document.createTreeWalker(
            chapter,
            NodeFilter.SHOW_TEXT
        );

        let node;

        while ((node = walker.nextNode())) {
            if (node.parentElement.closest('script,style')) continue;

            for (const [pattern, replacement] of mobileCopy) {
                node.nodeValue = node.nodeValue.replace(
                    pattern, replacement
                );
            }
        }
    });


    const assets = [
        'exterior',
        'entrance',
        'python',
        'aiml',
        'backend',
        'system-design',
        'registration'
    ];

    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const loaded = new Map();

    document.body.classList.add('mobile-cinematic');

    const world = document.createElement('div');
    world.id = 'mobileCinematicWorld';
    world.setAttribute('aria-hidden', 'true');

    const layers = [0, 1].map(() => {
        const layer = document.createElement('div');
        layer.className = 'cinematic-layer';
        world.appendChild(layer);
        return layer;
    });

    const shade = document.createElement('div');
    shade.className = 'cinematic-shade';
    world.appendChild(shade);

    document.body.prepend(world);

    function preload(index) {
        if (index < 0 || index >= assets.length) return;
        if (loaded.has(index)) return;

        const img = new Image();
        loaded.set(index, img);

        img.addEventListener('load', schedule, {once:true});
        img.decoding = 'async';
        img.src = `/ui/assets/mobile/${assets[index]}.webp`;
        return img;
    }

    preload(0);
    preload(1);

    function show(layer, index) {
        const img = preload(index) || loaded.get(index);

        if (!img?.complete || !img.naturalWidth) return false;

        if (layer.dataset.index !== String(index)) {
            layer.style.backgroundImage = `url("${img.src}")`;
            layer.dataset.index = index;
        }

        return true;
    }

    const clamp = n => Math.max(0, Math.min(1, n));
    let pending = false;

    function render() {
        pending = false;

        if (document.body.classList.contains('world-open')) return;

        const y = window.scrollY;

        let index = 0;

        while (
            index < chapters.length - 1 &&
            y >= chapters[index + 1].offsetTop
        ) index++;

        const start = chapters[index].offsetTop;
        const end = chapters[index + 1]?.offsetTop ||
            start + innerHeight;

        const progress = clamp((y - start) / Math.max(1, end - start));

        let a, b, mix;

        if (index === 0) {
            const phase = progress * 2;

            a = Math.min(1, Math.floor(phase));
            b = a + 1;
            mix = clamp((phase - a - .45) / .55);
        } else {
            a = Math.min(index + 1, assets.length - 1);
            b = Math.min(a + 1, assets.length - 1);
            mix = clamp((progress - .65) / .35);
        }

        preload(a);
        preload(b);
        preload(b + 1);

        const readyA = show(layers[0], a);
        const readyB = show(layers[1], b);

        if (readyA) {
            layers[0].style.opacity = '1';
            layers[1].style.opacity = readyB ? mix : 0;
        }

        if (!reduced.matches) {
            layers[0].style.transform =
                `scale(${1.02 + progress * .06})`;

            layers[1].style.transform =
                `scale(${1.06 - mix * .04})`;
        }
    }

    function schedule() {
        if (pending) return;
        pending = true;
        requestAnimationFrame(render);
    }

    addEventListener('scroll', schedule, {passive:true});
    addEventListener('resize', schedule, {passive:true});

    loaded.get(0)?.addEventListener('load', schedule);

    new MutationObserver(schedule).observe(document.body, {
        attributes: true,
        attributeFilter: ['class']
    });


    async function prepareCinematicWorld() {
        const privateAssets = [
            'private-arrival',
            'private-mission',
            'private-workshop',
            'private-knowledge',
            'private-evaluation',
            'private-library',
            'sculpture-compass',
            'sculpture-workshop',
            'sculpture-book',
            'sculpture-trophy',
            'sculpture-python',
            'sculpture-aiml',
            'sculpture-backend',
            'sculpture-system-design'
        ];

        const publicImages = assets.map((name,index) => {
            preload(index);
            return loaded.get(index);
        });

        // Preload all unique cinematic assets.
        const extraImages = privateAssets.map(name => {
            const img = new Image();
            img.decoding = 'async';
            img.src = `/ui/assets/mobile/${name}.webp`;
            return img;
        });

        const images = [...publicImages, ...extraImages];

        // Retain references to the prepared assets.
        window.wocPreparedImages = images;

        let completed = 0;

        window.wocLoading?.stage(
            `Preparing cinematic assets · 0/${images.length}`
        );

        async function prepare(img) {
            try {
                await img.decode();

                completed++;

                window.wocLoading?.stage(
                    `Preparing cinematic assets · ${completed}/${images.length}`
                );

                return true;
            } catch (error) {
                console.warn('Asset failed to decode:', img.src);
                return false;
            }
        }

        const results = await Promise.all(
            images.map(prepare)
        );

        schedule();

        await new Promise(resolve =>
            requestAnimationFrame(() =>
                requestAnimationFrame(resolve)
            )
        );

        if (results.every(Boolean)) {
            window.wocLoading?.ready();
        } else {
            window.wocLoading?.fallback(
                'Winter expedition ready with limited visuals'
            );
        }
    }

    prepareCinematicWorld();

    schedule();

    const status = document.querySelector('#status');
    if (status) status.hidden = true;
})();

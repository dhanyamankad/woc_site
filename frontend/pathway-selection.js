(() => {
    'use strict';

    const world = document.getElementById('newWorld');
    const hub = document.getElementById('worldHub');

    if (!world || !hub) return;

    const el = (tag, text, className) => {
        const node = document.createElement(tag);
        if (text != null) node.textContent = text;
        if (className) node.className = className;
        return node;
    };

    const dialog = el('dialog', null, 'ml-pathway-dialog');
    dialog.setAttribute('aria-labelledby','ml-pathway-title');
    document.body.append(dialog);

    let state = null;
    let saving = false;
    let autoOpened = false;
    let signature = '';

    function available() {
        return state?.selectionOpen &&
            state.state === 'AWAITING_SELECTION' &&
            !world.hidden &&
            !hub.hidden;
    }

    function deadlineText() {
        if (!state.deadline) {
            return 'Your 24-hour selection deadline begins when your allotment email is sent.';
        }

        const deadline = new Date(state.deadline);

        if (state.deadlineStage !== 'FINAL' && Date.now() >= deadline.getTime()) {
            return 'The initial deadline has passed. You can still choose while your reminder is pending.';
        }

        const label = deadline.toLocaleString('en-IN',{
            timeZone:'Asia/Kolkata',
            dateStyle:'medium',
            timeStyle:'short'
        });

        return (
            state.deadlineStage === 'FINAL'
                ? 'Final selection deadline: '
                : 'Please select by: '
        ) + label + ' IST';
    }

    function render() {
        if (!state) return;

        dialog.replaceChildren();

        const header = el('div',null,'ml-pathway-header');
        const kicker = el('p','MSTC · Winter of Code 9.0','ml-pathway-kicker');

        const heading = el('h2','Choose your ML pathway');
        heading.id = 'ml-pathway-title';

        header.append(
            kicker,
            heading,
            el(
                'p',
                'Two equally valid learning journeys. Choose the one that best matches your interests.'
            )
        );

        const deadline = el('p',deadlineText(),'ml-pathway-deadline');
        header.append(deadline);

        const form = el('form',null,'ml-pathway-form');
        const choices = el('fieldset',null,'ml-pathway-choices');

        const legend = el('legend','Available pathways');
        choices.append(legend);

        let selected = null;

        for (const option of state.pathways ?? []) {
            const card = el('label',null,'ml-pathway-card');

            const radio = el('input');
            radio.type = 'radio';
            radio.name = 'ml-pathway';
            radio.value = option.id;
            radio.required = true;

            const identity = el('div',null,'ml-pathway-identity');

            identity.append(
                el('span','Track '+option.code,'ml-pathway-code'),
                el('span','○','ml-pathway-indicator')
            );

            card.append(
                radio,
                identity,
                el('h3',option.name),
                el('p',option.description,'ml-pathway-description')
            );

            const topics = el('ul',null,'ml-pathway-topics');

            for (const topic of option.topics ?? []) {
                topics.append(el('li',topic));
            }

            card.append(topics);

            radio.addEventListener('change',() => {
                selected = option;
                confirm.disabled = false;
                confirm.textContent = 'Confirm Track '+option.code;
                for (const other of choices.querySelectorAll('.ml-pathway-card')) {
                    other.classList.toggle(
                        'is-selected',
                        other === card
                    );
                }
            });

            choices.append(card);
        }

        const footer = el('div',null,'ml-pathway-footer');
        const note = el(
            'p',
            'Once confirmed, your pathway can only be changed by a WoC administrator.',
            'ml-pathway-note'
        );

        const message = el('p','','ml-pathway-message');
        message.setAttribute('role','status');

        const actions = el('div',null,'ml-pathway-actions');

        const later = el('button','Decide later','ml-pathway-later');
        later.type = 'button';
        later.onclick = () => {
            if (!saving) dialog.close();
        };

        const confirm = el('button','Confirm pathway','ml-pathway-confirm');
        confirm.type = 'submit';
        confirm.disabled = true;

        actions.append(later,confirm);
        footer.append(note,message,actions);
        form.append(choices,footer);
        dialog.append(header,form);

        form.onsubmit = async event => {
            event.preventDefault();

            if (!selected || saving || !state?.selectionOpen) return;

            saving = true;
            confirm.disabled = true;
            later.disabled = true;

            for (const input of choices.querySelectorAll('input')) {
                input.disabled = true;
            }

            confirm.textContent = 'Confirming…';

            try {
                const response = await fetch('/api/pathways/select',{
                    method:'POST',
                    credentials:'same-origin',
                    headers:{'Content-Type':'application/json'},
                    body:JSON.stringify({pathwayId:selected.id})
                });

                if (!response.ok) {
                    const error = await response.json().catch(() => ({}));
                    throw new Error(error.error || 'Unable to confirm your pathway.');
                }

                autoOpened = true;
                dialog.close();

                document.getElementById('worldRefresh')?.click();

            } catch (error) {
                message.textContent = error.message;
                confirm.disabled = false;
                confirm.textContent = 'Confirm Track '+selected.code;
                later.disabled = false;

                for (const input of choices.querySelectorAll('input')) {
                    input.disabled = false;
                }
            } finally {
                saving = false;
            }
        };
    }

    function open() {
        if (!available() || saving || dialog.open) return;

        render();
        dialog.showModal();
        autoOpened = true;
    }

    function maybeOpen() {
        if (available() && !autoOpened &&
            !document.querySelector('dialog[open]')) {
            open();
        }
    }

    function update(next) {
        state = next;

        if (!next) {
            signature = '';
            autoOpened = false;
            if (dialog.open) dialog.close();
            return;
        }

        const nextSignature = JSON.stringify([
            next.state,
            next.deadline,
            next.selectionOpen,
            next.selectedPathway?.id,
            (next.pathways ?? []).map(p => p.id)
        ]);

        if (!next.selectionOpen && dialog.open) {
            dialog.close();
        }

        if (dialog.open && !saving && nextSignature !== signature) {
            render();
        }

        signature = nextSignature;
        maybeOpen();
    }

    dialog.addEventListener('cancel',event => {
        if (saving) event.preventDefault();
    });

    window.addEventListener('woc-ml-pathway',event => {
        update(event.detail);
    });

    window.addEventListener('woc-open-pathway-selection',open);

    const observer = new MutationObserver(() => {
        if (world.hidden && dialog.open && !saving) dialog.close();
        maybeOpen();
    });

    observer.observe(world,{attributes:true,attributeFilter:['hidden']});
    observer.observe(hub,{attributes:true,attributeFilter:['hidden']});

    update(window.wocPathwayState ?? null);

})();

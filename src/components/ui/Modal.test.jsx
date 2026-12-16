import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Modal from './Modal';
import ConfirmDialog from './ConfirmDialog';

describe('Modal & ConfirmDialog accessibility and focus stability (P0-2)', () => {
  beforeEach(() => {
    document.body.style.overflow = '';
  });

  it('does not tear down focus or reset body overflow when parent re-renders with inline onClose', async () => {
    const user = userEvent.setup();

    function ControlledWrapper() {
      const [open, setOpen] = useState(true);
      const [text, setText] = useState('');
      return (
        <div>
          <Modal isOpen={open} onClose={() => setOpen(false)} title="Edit Item">
            <label htmlFor="item-name">Name</label>
            <input id="item-name" value={text} onChange={(e) => setText(e.target.value)} />
            <button type="button">Save</button>
          </Modal>
        </div>
      );
    }

    render(<ControlledWrapper />);
    const input = screen.getByLabelText('Name');
    input.focus();
    await user.type(input, 'Hello');

    expect(document.activeElement).toBe(input);
    expect(input).toHaveValue('Hello');
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('gives stacked dialogs unique title IDs and keeps scroll locked until all close', async () => {
    const user = userEvent.setup();

    function StackedDialogs() {
      const [open1, setOpen1] = useState(true);
      const [open2, setOpen2] = useState(true);
      return (
        <>
          <Modal isOpen={open1} onClose={() => setOpen1(false)} title="First Modal">
            <button onClick={() => setOpen1(false)}>Close 1</button>
          </Modal>
          <Modal isOpen={open2} onClose={() => setOpen2(false)} title="Second Modal">
            <button onClick={() => setOpen2(false)}>Close 2</button>
          </Modal>
        </>
      );
    }

    render(<StackedDialogs />);
    const dialogs = screen.getAllByRole('dialog');
    expect(dialogs).toHaveLength(2);
    const id1 = dialogs[0].getAttribute('aria-labelledby');
    const id2 = dialogs[1].getAttribute('aria-labelledby');
    expect(id1).toBeTruthy();
    expect(id2).toBeTruthy();
    expect(id1).not.toBe(id2);
    expect(document.body.style.overflow).toBe('hidden');

    await user.click(screen.getByRole('button', { name: 'Close 2' }));
    expect(document.body.style.overflow).toBe('hidden');

    await user.click(screen.getByRole('button', { name: 'Close 1' }));
    expect(document.body.style.overflow).toBe('');
  });

  it('ConfirmDialog exposes alertdialog role with accessible name and description and closes once on Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <ConfirmDialog
        isOpen={true}
        onClose={onClose}
        onConfirm={vi.fn()}
        title="Delete record?"
        message="This cannot be undone."
      />
    );

    const dialog = screen.getByRole('alertdialog', { name: 'Delete record?' });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAccessibleDescription('This cannot be undone.');

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

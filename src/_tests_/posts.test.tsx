import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import LandingPage from '../posts';

const mockNavigate = vi.fn();

vi.mock('react-router', async () => {
  const actual = await vi.importActual('react-router');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('LandingPage', () => {
  it('renders hero with the new sovereign cloud headline', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(screen.getByText(/Open-Source & Self-Hosted/i)).toBeInTheDocument();
    expect(screen.getByText(/Spin up your own AI cloud/i)).toBeInTheDocument();
    expect(screen.getByText(/your own GCP software factory/i)).toBeInTheDocument();
  });

  it('shows a realistic human-to-agent dispatch conversation', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(screen.getByText(/hey can you add stripe webhooks/i)).toBeInTheDocument();
    expect(screen.getByText(/don't want to double-charge/i)).toBeInTheDocument();
    expect(screen.getByText(/40 tests pass, scan clean/i)).toBeInTheDocument();
    expect(screen.getByText(/yep go for it/i)).toBeInTheDocument();
    expect(screen.getByText(/DISCORD — LIVE DISPATCH/i)).toBeInTheDocument();
  });

  it('states the zero-middleman architecture claim', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(screen.getByText(/Your Accounts\. Zero Middleman\./i)).toBeInTheDocument();
    expect(screen.getByText(/SecureAgentBase runtime: None\./i)).toBeInTheDocument();
    expect(screen.getByText(/your factory keeps running/i)).toBeInTheDocument();
  });

  it('navigates to infra-setup on wizard click', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByText(/launch setup wizard/i));
    expect(mockNavigate).toHaveBeenCalledWith('/infra-setup');
  });

  it('renders the three value pillars with uniform cards', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(screen.getByText(/Your Stack, Zero Middleman/i)).toBeInTheDocument();
    expect(screen.getByText(/Any Model, No Platform Tax/i)).toBeInTheDocument();
    expect(screen.getByText(/Command From Discord, Verify in CI/i)).toBeInTheDocument();
  });

  it('claims nothing the pipeline does not enforce', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(screen.getByText(/agents never push to\s*main/i)).toBeInTheDocument();
  });

  it('renders the spec comparison table', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(screen.getByText(/Hosted Agent Clouds vs\. SecureAgentBase/i)).toBeInTheDocument();
    expect(screen.getByText(/Vendor-hosted sandbox & credits/i)).toBeInTheDocument();
    expect(screen.getByText(/Your own GCP VM/i)).toBeInTheDocument();
    expect(screen.getByText(/we step out after bootstrap/i)).toBeInTheDocument();
  });

  it('renders how it works with the new first step', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(screen.getByText('How It Works')).toBeInTheDocument();
    expect(screen.getByText(/Spin Up Your Cloud/i)).toBeInTheDocument();
    expect(screen.getByText(/Add role-based access/i)).toBeInTheDocument();
    expect(screen.getByText(/Agents Build, the Pipeline Verifies/i)).toBeInTheDocument();
    expect(screen.getByText(/Approve and Ship/i)).toBeInTheDocument();
  });

  it('mounts elements to the workbench with visible hardware', () => {
    const { container } = render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    // Code blocks and plaques have corner screws
    const screws = container.querySelectorAll('.screw');
    expect(screws.length).toBeGreaterThanOrEqual(8);

    // Pinned cards have pushpins
    const pins = container.querySelectorAll('.pushpin');
    expect(pins.length).toBeGreaterThanOrEqual(5);

    // The lobby board is frosted glass
    const lobbyBoard = container.querySelectorAll('.lobby-board');
    expect(lobbyBoard.length).toBe(1);

    // Etched-glass labels
    const etch = container.querySelectorAll('[class*="etch"]');
    expect(etch.length).toBeGreaterThanOrEqual(3);
  });

  it('uses the DESIGN.md graph paper identity (no cold gradients)', () => {
    const { container } = render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    const root = container.firstChild as HTMLElement;
    expect(root.className).toContain('graph-paper');
    expect(root.className).not.toContain('from-blue');
    expect(root.className).not.toContain('to-white');
  });
});

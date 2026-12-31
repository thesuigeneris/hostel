import { describe, expect, test } from 'bun:test';
import { accessAllows, TEAM_AREAS, teamAllows, teamMemberInputSchema } from '../src/hostel-team';

// PRP-23: what a hostel's manager and warden may open, and what an owner types to add them.

describe('hostel team roles', () => {
  test('a manager runs the day to day; a warden answers issues and the board and sees residents and the headcount', () => {
    const granted = (role: 'manager' | 'warden') => TEAM_AREAS.filter((a) => teamAllows(role, a));
    expect(granted('manager')).toEqual(['view', 'residents', 'residents.edit', 'rent', 'deposits', 'issues', 'community', 'enquiries', 'menu', 'kitchen', 'subscribers']);
    expect(granted('warden')).toEqual(['view', 'residents', 'issues', 'community', 'kitchen']);
  });

  test('owners and admins reach every area', () => {
    for (const a of TEAM_AREAS) {
      expect(accessAllows('owner', a)).toBe(true);
      expect(accessAllows('admin', a)).toBe(true);
    }
    expect(accessAllows('warden', 'rent')).toBe(false);
  });

  test('adding a person needs a mobile number, a name and a role', () => {
    expect(teamMemberInputSchema.safeParse({ phone: '98765 43210', name: 'Ravi Kumar', role: 'manager' }).success).toBe(true);
    expect(teamMemberInputSchema.safeParse({ phone: '12345', name: 'Ravi Kumar', role: 'manager' }).success).toBe(false);
    expect(teamMemberInputSchema.safeParse({ phone: '9876543210', name: 'R', role: 'manager' }).success).toBe(false);
    expect(teamMemberInputSchema.safeParse({ phone: '9876543210', name: 'Ravi', role: 'cook' }).success).toBe(false);
  });
});

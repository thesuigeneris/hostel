-- Synthetic live hostels for the search bench; $HOSTELS is replaced with the count. Run only on a disposable *_scale database.
truncate reviews, residencies, hostel_photos, room_types, owner_plans, hostels cascade;
delete from users where id like 'usr_scale%';
insert into users (id, phone, name, role, phone_verified_at)
select 'usr_scaleown', '7000000000', 'Scale Owner', 'owner', now();
insert into users (id, phone, name, role, phone_verified_at)
select 'usr_scale' || lpad(g::text, 6, '0'), (7100000000 + g)::text, 'Reviewer ' || g, 'tenant', now() from generate_series(1, 15) g;
create temp table areas(i int, name text, lat float, lng float) on commit drop;
insert into areas
select i, name, 17.38 + ((i * 37) % 41 - 20) * 0.006, 78.48 + ((i * 53) % 43 - 21) * 0.007
from unnest(array['Gachibowli','Madhapur','HiTech City','Kondapur','Ameerpet','Kukatpally','Financial District','Begumpet','SR Nagar','Dilsukhnagar',
  'Secunderabad','Banjara Hills','Jubilee Hills','Miyapur','Manikonda','Nanakramguda','KPHB Colony','Uppal','LB Nagar','Mehdipatnam',
  'Tolichowki','Chanda Nagar','Lingampally','Nallagandla','Kothaguda','Somajiguda','Punjagutta','Erragadda','Moosapet','Bachupally',
  'Nizampet','Pragathi Nagar','Kompally','Alwal','Malkajgiri','Tarnaka','Habsiguda','Nacharam','Kothapet','Vanasthalipuram',
  'Hayathnagar','Attapur','Rajendra Nagar','Narsingi','Kokapet','Gandipet','Shamshabad','Tellapur','Bowenpally','Trimulgherry',
  'Marredpally','Himayatnagar','Abids','Koti','Nampally','Lakdikapul','Khairatabad','Masab Tank','Saidabad','Malakpet'])
  with ordinality as t(name, i);
insert into hostels (id, owner_id, slug, name, area, address, lat, lng, gender_type, contact_phone, food_available, status, partner_status)
select 'hst_scale' || lpad(g::text, 7, '0'), 'usr_scaleown', 'scale-hostel-' || g,
  (array['Sri','Royal','Green','Sai','Lotus','City','Comfort','Elite','Happy','Star'])[1 + g % 10] || ' ' ||
  (array['Residency','Stay','PG','Hostel','Homes','Living','Nest','Inn'])[1 + (g / 10) % 8] || ' ' || g,
  a.name, 'Road ' || (g % 40 + 1) || ', ' || a.name, a.lat + ((g::bigint * 7919) % 1000 - 500) * 0.00003, a.lng + ((g::bigint * 104729) % 1000 - 500) * 0.00003,
  (array['boys','girls','coliving'])[1 + g % 3]::gender_type, '9' || lpad((g % 999999999)::text, 9, '0'), g % 4 <> 0, 'live',
  (case when g % 10 = 0 then 'verified' else 'none' end)::partner_status
from generate_series(1, $HOSTELS) g
join areas a on a.i = 1 + floor(60 * power(((g * 2654435761::bigint) % 1000000) / 1000000.0, 2))::int;
insert into owner_plans (id, hostel_id, plan, start_date)
select 'opl_' || substr(id, 5), id, 'free', current_date from hostels;
insert into room_types (id, hostel_id, sharing, monthly_rent, total_beds, beds_available)
select 'rmt_' || substr(h.id, 5) || '_' || k, h.id, (array['private','2-sharing','3-sharing','4-sharing'])[k]::sharing,
  4000 + ((substr(h.id, 10)::int * 31 + k * 977) % 9000), 6 + k * 2, ((substr(h.id, 10)::int + k) % (7 + k * 2))
from hostels h cross join generate_series(1, 4) k
where k <= 1 + substr(h.id, 10)::int % 4;
insert into hostel_photos (id, hostel_id, url, sort_order)
select 'pho_' || substr(h.id, 5) || '_' || k, h.id, '/uploads/pho_scaleplaceholder' || k || '.jpg', k
from hostels h cross join generate_series(1, 3) k;
insert into residencies (id, user_id, phone, name, hostel_id, source, start_date, end_date, status)
select 'res_' || substr(h.id, 5) || '_' || u, 'usr_scale' || lpad(u::text, 6, '0'), (7100000000 + u)::text, 'Reviewer ' || u,
  h.id, 'subscription', current_date - 200, current_date - 20, 'ended'
from hostels h cross join generate_series(1, 15) u
where u <= substr(h.id, 10)::int % 16;
insert into reviews (id, hostel_id, user_id, residency_id, rating, cleanliness, food, safety, responsiveness, body)
select 'rev_' || substr(r.id, 5), r.hostel_id, r.user_id, r.id, 2 + (length(r.id) + ascii(right(r.id, 1))) % 4,
  3, 4, 4, 3, 'Clean rooms and helpful staff.'
from residencies r where r.id like 'res_scale%';

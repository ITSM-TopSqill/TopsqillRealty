-- Put a new business listing on the wall as a post, same as a real estate listing,
-- requirement or job already do.
alter type post_kind add value if not exists 'business_listing';

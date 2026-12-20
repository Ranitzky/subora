UPDATE settings
SET body = json_insert(body, '$.Methods[#]', 'Prepaid')
WHERE id = 1
  AND json_type(body, '$.Methods') = 'array'
  AND json_array_length(body, '$.Methods') < 150
  AND NOT EXISTS (
    SELECT 1 FROM json_each(body, '$.Methods') WHERE value = 'Prepaid'
  );
